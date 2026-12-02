//! Bounded thumbnails from ImageIO. The decoder only sees bytes already read
//! through the attachment's verified file descriptor.
use objc2_core_foundation::{
    CFBoolean, CFData, CFDictionary, CFMutableData, CFNumber, CFRetained, CFString, CFType,
};
use std::ptr::{null, NonNull};

type Opaque = CFType;
type Options = CFDictionary<CFString, CFType>;

#[link(name = "ImageIO", kind = "framework")]
extern "C" {
    static kCGImageSourceCreateThumbnailFromImageAlways: &'static CFString;
    static kCGImageSourceCreateThumbnailWithTransform: &'static CFString;
    static kCGImageSourceThumbnailMaxPixelSize: &'static CFString;
    fn CGImageSourceCreateWithData(data: &CFData, options: *const Options) -> *mut Opaque;
    fn CGImageSourceCreateThumbnailAtIndex(
        source: &Opaque,
        index: usize,
        options: &Options,
    ) -> *mut Opaque;
    fn CGImageDestinationCreateWithData(
        data: &CFMutableData,
        format: &CFString,
        count: usize,
        options: *const Options,
    ) -> *mut Opaque;
    fn CGImageDestinationAddImage(destination: &Opaque, image: &Opaque, options: *const Options);
    fn CGImageDestinationFinalize(destination: &Opaque) -> bool;
}

pub(super) fn png(bytes: &[u8]) -> Option<Vec<u8>> {
    let input = CFData::from_bytes(bytes);
    let output = CFMutableData::new(None, 0)?;
    let format = CFString::from_str("public.png");
    let dimension = CFNumber::new_i32(480);
    let yes = CFBoolean::new(true);
    // ImageIO's Create functions transfer an owned CF reference when non-null.
    // The dictionary retains its values and all references outlive the calls.
    unsafe {
        let source =
            CFRetained::from_raw(NonNull::new(CGImageSourceCreateWithData(&input, null()))?);
        let options = Options::from_slices(
            &[
                kCGImageSourceCreateThumbnailFromImageAlways,
                kCGImageSourceCreateThumbnailWithTransform,
                kCGImageSourceThumbnailMaxPixelSize,
            ],
            &[yes, yes, &dimension],
        );
        let image = CFRetained::from_raw(NonNull::new(CGImageSourceCreateThumbnailAtIndex(
            &source, 0, &options,
        ))?);
        let destination = CFRetained::from_raw(NonNull::new(CGImageDestinationCreateWithData(
            &output,
            &format,
            1,
            null(),
        ))?);
        CGImageDestinationAddImage(&destination, &image, null());
        CGImageDestinationFinalize(&destination).then(|| output.to_vec())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downscales_large_png_and_rejects_invalid_data() {
        let mut input = Vec::new();
        {
            let mut encoder = ::png::Encoder::new(&mut input, 960, 120);
            encoder.set_color(::png::ColorType::Grayscale);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(&vec![128; 960 * 120])
                .unwrap();
        }
        let thumbnail = png(&input).unwrap();
        assert_eq!(
            u32::from_be_bytes(thumbnail[16..20].try_into().unwrap()),
            480
        );
        assert_eq!(
            u32::from_be_bytes(thumbnail[20..24].try_into().unwrap()),
            60
        );
        assert!(png(b"invalid image bytes").is_none());
    }
}
