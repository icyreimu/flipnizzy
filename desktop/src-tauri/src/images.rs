//! Resizing and JPEG encoding for scans (Gemini input, preview, history thumbnail).

use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::DynamicImage;

/// Longest side at most `max`, keeping the aspect ratio. Never upscales.
pub fn fit(img: &DynamicImage, max: u32) -> DynamicImage {
    if img.width().max(img.height()) <= max {
        return img.clone();
    }
    img.resize(max, max, FilterType::Triangle)
}

pub fn jpeg(img: &DynamicImage, quality: u8) -> Vec<u8> {
    let mut buf = Vec::new();
    let rgb = img.to_rgb8();
    let mut enc = JpegEncoder::new_with_quality(&mut buf, quality);
    if enc.encode_image(&rgb).is_err() {
        buf.clear();
    }
    buf
}

pub fn base64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

pub fn data_url(img: &DynamicImage, max: u32, quality: u8) -> String {
    format!("data:image/jpeg;base64,{}", base64(&jpeg(&fit(img, max), quality)))
}

pub fn decode(bytes: &[u8]) -> Option<DynamicImage> {
    image::load_from_memory(bytes).ok()
}

pub fn from_rgba(width: u32, height: u32, rgba: Vec<u8>) -> Option<DynamicImage> {
    image::RgbaImage::from_raw(width, height, rgba).map(DynamicImage::ImageRgba8)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shrinks_and_encodes() {
        let img = from_rgba(3200, 1600, vec![128; 3200 * 1600 * 4]).unwrap();
        let small = fit(&img, 1600);
        assert_eq!((small.width(), small.height()), (1600, 800));
        assert!(jpeg(&small, 80).starts_with(&[0xFF, 0xD8]));
        assert!(decode(&jpeg(&small, 80)).is_some());
    }
}
