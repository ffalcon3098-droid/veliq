use image::imageops::FilterType;
use image::ImageReader;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperAccentInfo {
    pub wallpaper_path: String,
    pub accent_hex: String,
    pub palette: Vec<String>,
}

/// Reads the current Windows desktop wallpaper path via Win32 `SPI_GETDESKWALLPAPER`.
pub fn current_wallpaper_path() -> Result<String, String> {
    let mut buf = [0u16; 520];
    let ok = unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buf.len() as u32,
            Some(buf.as_mut_ptr() as *mut _),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    };
    if ok.is_err() {
        return Err("Failed to query current Windows desktop wallpaper".into());
    }
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let path = String::from_utf16_lossy(&buf[..len]).trim().to_string();
    if path.is_empty() {
        return Err("No active desktop wallpaper image configured".into());
    }
    Ok(path)
}

fn rgb_to_hsl_saturation_luminance(r: u8, g: u8, b: u8) -> (f32, f32) {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let l = (max + min) * 0.5;
    let d = max - min;
    if d < 1e-4 {
        return (0.0, l);
    }
    let s = if l > 0.5 {
        d / (2.0 - max - min)
    } else {
        d / (max + min)
    };
    (s, l)
}

fn hex_string(r: u8, g: u8, b: u8) -> String {
    format!("#{r:02X}{g:02X}{b:02X}")
}

/// Computes a harmonious accent hex and up to 5 palette swatches from raw RGB pixel samples.
pub fn extract_accent_from_rgb_samples(samples: &[[u8; 3]]) -> (String, Vec<String>) {
    if samples.is_empty() {
        return ("#6C6396".to_string(), vec!["#6C6396".to_string()]);
    }

    // Quantize to 12-bit RGB buckets (4 bits per channel) for fast dominant-tone clustering.
    let mut buckets: HashMap<u16, (u64, u64, u64, u64, f32)> = HashMap::new();
    for &[r, g, b] in samples {
        let key = (((r as u16) >> 4) << 8) | (((g as u16) >> 4) << 4) | ((b as u16) >> 4);
        let (sat, lum) = rgb_to_hsl_saturation_luminance(r, g, b);
        // Favor chromatic, readable mid-tones over near-black/near-white extremes.
        let lum_score = 1.0 - (lum - 0.52).abs() * 1.45;
        let weight = (0.15 + sat * 2.2) * lum_score.max(0.08);
        let entry = buckets.entry(key).or_insert((0, 0, 0, 0, 0.0));
        entry.0 += 1;
        entry.1 += r as u64;
        entry.2 += g as u64;
        entry.3 += b as u64;
        entry.4 += weight;
    }

    let mut ranked: Vec<(u8, u8, u8, f32)> = buckets
        .into_values()
        .map(|(count, rs, gs, bs, score)| {
            let avg_r = (rs / count).min(255) as u8;
            let avg_g = (gs / count).min(255) as u8;
            let avg_b = (bs / count).min(255) as u8;
            (avg_r, avg_g, avg_b, score)
        })
        .collect();

    ranked.sort_by(|a, b| b.3.partial_cmp(&a.3).unwrap_or(std::cmp::Ordering::Equal));

    // Deduplicate swatches by minimum Manhattan color distance so palette feels varied.
    let mut palette_rgb: Vec<[u8; 3]> = Vec::new();
    for (r, g, b, _) in ranked {
        let too_close = palette_rgb.iter().any(|&[pr, pg, pb]| {
            (r as i32 - pr as i32).abs()
                + (g as i32 - pg as i32).abs()
                + (b as i32 - pb as i32).abs()
                < 72
        });
        if !too_close {
            palette_rgb.push([r, g, b]);
            if palette_rgb.len() >= 5 {
                break;
            }
        }
    }

    if palette_rgb.is_empty() {
        return ("#6C6396".to_string(), vec!["#6C6396".to_string()]);
    }

    let primary = hex_string(palette_rgb[0][0], palette_rgb[0][1], palette_rgb[0][2]);
    let palette = palette_rgb
        .into_iter()
        .map(|[r, g, b]| hex_string(r, g, b))
        .collect();
    (primary, palette)
}

/// Samples the active Windows wallpaper on disk into an Atelier accent + 5-color palette.
pub fn extract_wallpaper_accent() -> Result<WallpaperAccentInfo, String> {
    let path_str = current_wallpaper_path()?;
    let path = Path::new(&path_str);
    if !path.is_file() {
        return Err(format!("Wallpaper file is not accessible: {path_str}"));
    }

    let reader = ImageReader::open(path)
        .map_err(|e| format!("Could not open wallpaper image ({path_str}): {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("Could not inspect wallpaper format ({path_str}): {e}"))?;
    let img = reader
        .decode()
        .map_err(|e| format!("Could not decode wallpaper image ({path_str}): {e}"))?;
    let small = img.resize_exact(48, 48, FilterType::Triangle).to_rgb8();
    let samples: Vec<[u8; 3]> = small.pixels().map(|p| p.0).collect();
    let (accent_hex, palette) = extract_accent_from_rgb_samples(&samples);

    Ok(WallpaperAccentInfo {
        wallpaper_path: path_str,
        accent_hex,
        palette,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_dominant_chromatic_accent_and_distinct_palette() {
        let mut samples = Vec::new();
        // Mostly muted charcoal background plus rich teal & warm amber accents.
        for _ in 0..80 {
            samples.push([28, 30, 36]);
        }
        for _ in 0..50 {
            samples.push([45, 148, 162]);
        }
        for _ in 0..20 {
            samples.push([214, 142, 74]);
        }
        let (accent, palette) = extract_accent_from_rgb_samples(&samples);
        assert!(accent.starts_with('#') && accent.len() == 7);
        assert_eq!(accent, "#2D94A2");
        assert!(palette.len() >= 2);
        assert!(palette.contains(&"#D68E4A".to_string()));
    }
}
