//! Time-limited cache that also merges identical lookups that are already running.

use futures::future::{BoxFuture, FutureExt, Shared};
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

type Flight<T, E> = Shared<BoxFuture<'static, Result<T, E>>>;

struct Inner<T, E> {
    done: HashMap<String, (Instant, T)>,
    order: VecDeque<String>,
    inflight: HashMap<String, Flight<T, E>>,
}

pub struct TtlCache<T: Clone + Send + Sync + 'static, E: Clone + Send + Sync + 'static = String> {
    max: usize,
    inner: Mutex<Inner<T, E>>,
}

impl<T: Clone + Send + Sync + 'static, E: Clone + Send + Sync + 'static> TtlCache<T, E> {
    pub fn new(max: usize) -> Self {
        Self { max, inner: Mutex::new(Inner { done: HashMap::new(), order: VecDeque::new(), inflight: HashMap::new() }) }
    }

    /// Returns the value and whether it came from the cache or another caller's lookup.
    pub async fn get<F>(&self, key: &str, ttl: Duration, force: bool, make: F) -> Result<(T, bool), E>
    where
        F: FnOnce() -> BoxFuture<'static, Result<T, E>>,
    {
        let (flight, shared) = {
            let mut g = self.inner.lock().unwrap();
            if !force && !ttl.is_zero() {
                if let Some((at, v)) = g.done.get(key) {
                    if at.elapsed() < ttl {
                        return Ok((v.clone(), true));
                    }
                }
            }
            match g.inflight.get(key) {
                Some(f) => (f.clone(), true),
                None => {
                    let f = make().shared();
                    g.inflight.insert(key.to_string(), f.clone());
                    (f, false)
                }
            }
        };
        let res = flight.clone().await;
        let mut g = self.inner.lock().unwrap();
        if g.inflight.get(key).map(|f| f.ptr_eq(&flight)).unwrap_or(false) {
            g.inflight.remove(key);
        }
        if let Ok(v) = &res {
            if g.done.insert(key.to_string(), (Instant::now(), v.clone())).is_none() {
                g.order.push_back(key.to_string());
            }
            while g.order.len() > self.max {
                if let Some(old) = g.order.pop_front() {
                    g.done.remove(&old);
                }
            }
        }
        res.map(|v| (v, shared))
    }

    pub fn clear(&self) {
        let mut g = self.inner.lock().unwrap();
        g.done.clear();
        g.order.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[tokio::test]
    async fn merges_caches_and_forces() {
        let cache = Arc::new(TtlCache::<u32, String>::new(10));
        let runs = Arc::new(AtomicUsize::new(0));
        let make = |runs: Arc<AtomicUsize>| {
            move || {
                async move {
                    runs.fetch_add(1, Ordering::SeqCst);
                    tokio::time::sleep(Duration::from_millis(50)).await;
                    Ok(7)
                }
                .boxed()
            }
        };
        let ttl = Duration::from_secs(60);
        let (a, b) = tokio::join!(cache.get("k", ttl, false, make(runs.clone())), cache.get("k", ttl, false, make(runs.clone())));
        assert_eq!((a.unwrap().0, b.unwrap().1), (7, true));
        assert_eq!(runs.load(Ordering::SeqCst), 1);
        assert!(cache.get("k", ttl, false, make(runs.clone())).await.unwrap().1);
        cache.get("k", ttl, true, make(runs.clone())).await.unwrap();
        assert_eq!(runs.load(Ordering::SeqCst), 2);
    }
}
