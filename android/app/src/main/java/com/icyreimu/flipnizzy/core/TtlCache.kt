package com.icyreimu.flipnizzy.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * Time-limited cache that also merges identical in-flight lookups. Port of TtlCache in src/util.js.
 * A lookup keeps running while anyone is still waiting for it; when the last waiter is cancelled
 * (e.g. you started a new scan), the lookup is cancelled too.
 */
class TtlCache<V>(private val max: Int = 500) {

    private class Entry<V>(val at: Long, val value: V)
    private class Flight<V>(val deferred: Deferred<V>) {
        var waiters = 1
    }

    private val map = LinkedHashMap<String, Entry<V>>()
    private val inflight = HashMap<String, Flight<V>>()
    private val mutex = Mutex()

    /** Returns the value and whether it came from the cache (or another caller's lookup). */
    suspend fun get(
        key: String,
        ttlMs: Long,
        force: Boolean,
        scope: CoroutineScope,
        producer: suspend () -> V,
    ): Pair<V, Boolean> {
        repeat(2) {
            var shared = false
            val flight: Flight<V> = mutex.withLock {
                if (!force && ttlMs > 0) {
                    val hit = map[key]
                    if (hit != null && System.currentTimeMillis() - hit.at < ttlMs) return hit.value to true
                }
                val existing = inflight[key]
                if (existing != null && !existing.deferred.isCancelled && existing.waiters > 0) {
                    existing.waiters++
                    shared = true
                    existing
                } else {
                    Flight(scope.async { producer() }).also { inflight[key] = it }
                }
            }
            try {
                val value = flight.deferred.await()
                withContext(NonCancellable) {
                    mutex.withLock {
                        if (inflight[key] === flight) inflight.remove(key)
                        map.remove(key)
                        map[key] = Entry(System.currentTimeMillis(), value)
                        if (map.size > max) map.remove(map.keys.first())
                    }
                }
                return value to shared
            } catch (e: CancellationException) {
                withContext(NonCancellable) {
                    mutex.withLock {
                        flight.waiters--
                        if (flight.waiters <= 0 && !flight.deferred.isCompleted) flight.deferred.cancel()
                        if (inflight[key] === flight && (flight.waiters <= 0 || flight.deferred.isCancelled)) inflight.remove(key)
                    }
                }
                // We're still wanted, but the shared lookup was dropped by everyone else: run our own.
                if (!currentCoroutineContext().isActive) throw e
            } catch (e: Throwable) {
                withContext(NonCancellable) {
                    mutex.withLock { if (inflight[key] === flight) inflight.remove(key) }
                }
                throw e
            }
        }
        throw CancellationException("lookup cancelled")
    }

    suspend fun clear() = mutex.withLock { map.clear() }
}
