use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherSnapshot {
    pub city: String,
    pub temperature_c: f64,
    pub apparent_c: f64,
    pub wind_kmh: f64,
    pub weather_code: i32,
    pub condition: String,
    pub status: String, // "ready" | "error"
    pub error_message: Option<String>,
}

impl Default for WeatherSnapshot {
    fn default() -> Self {
        Self {
            city: "Istanbul".to_string(),
            temperature_c: 0.0,
            apparent_c: 0.0,
            wind_kmh: 0.0,
            weather_code: 0,
            condition: "Loading".to_string(),
            status: "loading".to_string(),
            error_message: None,
        }
    }
}

#[derive(Deserialize)]
struct OpenMeteoResp {
    current: Option<CurrentWeather>,
}

#[derive(Deserialize)]
struct CurrentWeather {
    temperature_2m: f64,
    apparent_temperature: f64,
    wind_speed_10m: f64,
    weather_code: i32,
}

#[derive(Deserialize)]
struct GeoResp {
    results: Option<Vec<GeoHit>>,
}

#[derive(Deserialize)]
struct GeoHit {
    name: String,
    latitude: f64,
    longitude: f64,
}

pub fn fetch_weather(city: &str) -> WeatherSnapshot {
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(5))
        .build();

    let (resolved_name, lat, lon) = resolve_city(&agent, city).unwrap_or_else(|| {
        (
            if city.trim().is_empty() {
                "Istanbul".to_string()
            } else {
                city.to_string()
            },
            41.0082,
            28.9784,
        )
    });

    let url = format!(
        "https://api.open-meteo.com/v1/forecast?latitude={lat:.4}&longitude={lon:.4}&current=temperature_2m,apparent_temperature,wind_speed_10m,weather_code"
    );

    match agent.get(&url).call() {
        Ok(resp) => match resp.into_json::<OpenMeteoResp>() {
            Ok(data) => {
                if let Some(cur) = data.current {
                    WeatherSnapshot {
                        city: resolved_name,
                        temperature_c: cur.temperature_2m,
                        apparent_c: cur.apparent_temperature,
                        wind_kmh: cur.wind_speed_10m,
                        weather_code: cur.weather_code,
                        condition: describe_wmo_code(cur.weather_code).to_string(),
                        status: "ready".to_string(),
                        error_message: None,
                    }
                } else {
                    WeatherSnapshot {
                        city: resolved_name,
                        status: "error".to_string(),
                        condition: "Unavailable".to_string(),
                        error_message: Some("Weather data missing.".to_string()),
                        ..Default::default()
                    }
                }
            }
            Err(e) => WeatherSnapshot {
                city: resolved_name,
                status: "error".to_string(),
                condition: "Offline".to_string(),
                error_message: Some(format!("Parse error: {e}")),
                ..Default::default()
            },
        },
        Err(e) => WeatherSnapshot {
            city: resolved_name,
            status: "error".to_string(),
            condition: "Offline".to_string(),
            error_message: Some(format!("Network error: {e}")),
            ..Default::default()
        },
    }
}

fn resolve_city(agent: &ureq::Agent, city: &str) -> Option<(String, f64, f64)> {
    let trimmed = city.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("Istanbul") {
        return Some(("Istanbul".to_string(), 41.0082, 28.9784));
    }
    let encoded: String = trimmed
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '+' })
        .collect();
    let url = format!(
        "https://geocoding-api.open-meteo.com/v1/search?name={encoded}&count=1&language=en&format=json"
    );
    let resp = agent.get(&url).call().ok()?;
    let geo = resp.into_json::<GeoResp>().ok()?;
    let hit = geo.results?.into_iter().next()?;
    Some((hit.name, hit.latitude, hit.longitude))
}

fn describe_wmo_code(code: i32) -> &'static str {
    match code {
        0 => "Clear",
        1 | 2 => "Partly Cloudy",
        3 => "Overcast",
        45 | 48 => "Fog",
        51..=57 => "Drizzle",
        61..=67 | 80..=82 => "Rain",
        71..=77 | 85 | 86 => "Snow",
        95..=99 => "Thunderstorm",
        _ => "Cloudy",
    }
}
