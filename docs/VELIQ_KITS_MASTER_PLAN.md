# VELIQ — Tek Çekirdek Motor, Üç Uzmanlık Kiti & Web Sitesi Master Planı

> **Amaç:** VELIQ'i yazılımcılar için güçlü bir geliştirici dock'unun ötesine taşıyıp; **Endüstriyel Hub (Otomasyon · Mekanik/Elektrik Tasarım · Teknik Satış)** ve **PC / MMORPG Oyuncuları** için de doğrudan değer üreten, ancak sıfır karmaşa yaratan **3 Kitli Yerel Çalışma Alanı (Local-First Workspace Hub)** mimarisine kavuşturmak; aynı vizyonu `veliq.online` üzerinde akıcı görsel geçişlerle sergilemek.

---

## 1. Vizyon & Temel Felsefe ("Tek Çekirdek Motor, Üç Uzmanlık Kiti — Sıfır Karmaşa")

### Problem
Yazılımcı araçları (AI Agent Center, Git, Docker, Portlar), endüstriyel saha/satış araçları (PLC/Modbus/OPC-UA ağı, RAL renk seçici, CAD sahne çarkı, saha keşif çizimi, teklif takt süresi hesaplayıcı) ve MMORPG/oyuncu araçları (JR/BDW/FT etkinlik sayacı, AFK farm pencere gözlemcisi, pazar panosu) aynı anda aynı masaüstü çubuğuna yığılırsa ortaya bilişsel yükü yüksek, dağınık ve kimliği belirsiz bir "İsviçre çakısı" çıkar.

### Çözüm: `%80` Ortak Çekirdek Motor + `%20` Seçilebilir Kit Katmanı
Alt katmanda çalışan motorun yaklaşık `%80`'i zaten üç kitle için ortaktır:

- **3-Zone Dock & 4 Özgün Mimari:** `Split Islands`, `Monolith HUD`, `Kinetic Shelf`, `Editorial Mono`
- **Atelier Yüzey Motoru:** `Parchment`, `Nocturne` ve otomatik `Timeline (06:30 / 19:00)` yüzeyleri + duvar kağıdından vurgu rengi çıkarma + `EN / TR / ES / DE`
- **Macro Ring (`0–8`) & Spatial Desk Studio:** Pencere düzenlerini tek kısayolla (`Ctrl+Alt+L`) çoklu monitörlere dizme
- **Yerel HTTPS/WSS Companion (`TLS + Tek Kullanımlık WS Bileti`):** Bulut/hesap gerektirmeden aynı ağdaki telefon/tabletten kontrol, pencere önizleme ve çizimli görev gönderme (`QA Canvas`)
- **Ortak Çekirdek Araçlar:** Clipboard/Snippet Kasası, Zamanlayıcılar, Ekran Renk Seçici (`Eyedropper`), Sistem/Ağ Telemetrisi (`CPU/RAM/Pil/NIC`), Yerel SQLite & İmzalı Auto-Updater

```mermaid
flowchart TD
    Core["Ortak Cekirdek Motor (3-Zone Dock, Macro Ring 0-8, Atelier Studio, Yerel HTTPS/WSS Companion, SQLite)"]
    KitSwitch{"Secilebilir Workspace Kit (activeKit)"}
    Core --> KitSwitch

    KitSwitch -->|"builder"| B1["AI & Software Builders"]
    KitSwitch -->|"industrial"| I1["Industrial Hub (Otomasyon, Tasarim, Satis)"]
    KitSwitch -->|"gaming"| G1["PC & MMORPG Gaming"]
    KitSwitch -->|"hybrid"| H1["Sahneye Bagli Gecis (Layout-Bound Widgets)"]

    B1 --> B2["Agent Center, Approval Ribbon, Ports, Git, Docker, Logs"]
    I1 --> I2["Cell IP/Modbus/S7 Radari, RAL Eyedropper, Client Pitch Mode, Saha Kesif Companion"]
    G1 --> G2["MMO Etkinlik/Boss Sayaci, AFK Watchdog Snapshot, Merchant Pano, Game Sense"]
    H1 --> I2
    H1 --> G2
```

---

## 2. Karmaşıklığı Yönetme Mekanizması (4 Katmanlı UX Kuralı)

Kullanıcı hangi dünyadan gelirse gelsin ekranda yalnızca kendi işiyle ilgili **3–4 odaklı araç** görür:

| Katman | Mekanizma | Kullanıcıya Etkisi |
| --- | --- | --- |
| **1. İlk Kurulum & 1-Tık Kit Seçici (`activeKit`)** | Kurulumda veya Atelier Studio'da `Builder`, `Industrial`, `Gaming` veya `Hybrid` seçimi | Seçilmeyen kitlerin widget'ları, jargonları, popover'ları ve ayar sekmeleri tamamen gizlenir. |
| **2. Sahneye Bağlı Dock (`Layout-Bound Widgets`)** | Her `Macro Ring (0–8)` sahnesi opsiyonel `kitOverride` ve `enabledWidgetsOverride` tutar | Gündüz `Slot 1: Devreye Alma / İş` seçiliyken iş araçları, akşam `Ctrl+Alt+L` ile `Slot 2: MMORPG / Oyun` seçildiğinde oyun araçları otomatik yüklenir. |
| **3. Adaptif Telefon Companion** | `CompanionApp` masaüstünün `activeKit` değerini okur | Telefondaki ana ekran 20 buton yerine aktif moda göre en sık kullanılan 3 kartı (`Now / Do / Note`) gösterir. |
| **4. Web Sitesinde (`veliq.online`) 3'lü Senaryo Seçici** | Hero altında 3 uzmanlık sekmesi (`Builders`, `Industrial`, `Gaming`) | Ziyaretçi hangi sekmeye tıklarsa sayfadaki Macro Ring, Dock bar ve Companion demosu anında o mesleğin diline ve ekranına dönüşür. |

---

## 3. Üç Uzmanlık Kiti — Tüm Teknik ve Ürün Detayları

### Kit 1: `Builder / Vibe Coder Kit` (Mevcut + Güçlendirilmiş)
* **Hedef Kitle:** AI destekli yazılım geliştiriciler (`Claude Code`, `Codex CLI`, `Cursor`, `Antigravity`, `Gemini CLI`).
* **Dock & Masaüstü Araçları:**
  * **Live AI Approval Ribbon:** Yerel AI ajanları izin istediğinde dock genişleyerek canlı **`Allow` / `Deny`** şeridine dönüşür.
  * **Vibe Agent Center (`Vibe / Workspace / Connect`):** Deep Vibe Focus (`Ctrl+Alt+V`), ortam sesleri (`Lo-Fi`, `Rain`, `Cafe`, `Brown Noise`), Pomodoro, 1-tık yerel CLI hook kurulumu ve `dockctl` CLI (`fetch`, `status`, `mcp`, `emit`).
  * **Dev Ops Widget'ları:** Dev Port Radar (canlı port tarama, tarayıcıda aç / kill PID), Git Pulse & 1-tık WIP Checkpoint, Docker Container kontrolü (`--` ve ID doğrulamalı), Live Log Tailer, Prompt Vault & Snippets, Screen Eyedropper (`#HEX` + Tailwind token).
* **Macro Ring (`0–8`) Şablonları:**
  * `Slot 0: Resume Last State` · `Slot 1: Coding & Terminal` · `Slot 2: Deep Vibe Focus` · `Slot 3: PR Review & Docs` · `Slot 4: Full-Stack Debug`
* **Companion (`HTTPS/WSS`) Modu:**
  * Uzaktan AI İzin Onayı (`Allow / Deny`), Güvenli Makrolar (`npm test`, `cargo check`, `Git WIP`), Ekran Görüntüsü Üzerine Çizimli QA Görevi (`QA Canvas`).

---

### Kit 2: `Industrial Hub Kit` (Otomasyon · Mekanik/Elektrik Tasarım · Teknik Satış)
Marka bağımsız; fabrika sahası, atölye ve müşteri toplantısı odaklı, **%100 Offline & TISAX / NDA uyumlu** mühendislik paketi (hiçbir fabrika verisi buluta çıkmaz).

#### Alt Rol A — Endüstriyel Otomasyon & Saha Devreye Alma (Commissioning)
* **Industrial Network & Subnet Radar Widget (`ind_net`):**
  * Aktif fiziksel Ethernet adaptörünün (`NIC`) statik IP ve subnet bilgisini dock üzerinde canlı gösterir (`NIC: 192.168.1.250/24`). Yanlış IP/subnet yüzünden zaman kaybını önler.
  * Yalnızca kullanıcının manuel eklediği saha cihazlarını (PLC, Robot, HMI, Kamera, Sürücü, I/O modülleri) düşük etkiyle izler: varsayılan hafif **ICMP/ping**, cihaz bazında isteğe bağlı (`opt-in`) standart endüstriyel TCP port yoklaması (**Modbus TCP `502`**, **Siemens S7 `102`**, **OPC-UA `4840`**, **EtherNet/IP `44818`**, **MQTT `1883`**, özel TCP). Eski PLC'lerde bağlantı slotu tüketmemek ve fabrika IDS/firewall alarmlarını tetiklememek için sakin aralık (`10–30 sn`, durdurulabilir), temiz soket kapanışı ve `≤ 4` eşzamanlı soket sınırı uygulanır.
  * Kopan cihaz olduğunda dock üzerinde `Cell: 5/5 Online` yerine anında kırmızı/kehribar uyarı verir (`PLC .10 Offline`).
* **1-Tık Vardiya & Revizyon Yedeği (`Shift Handover Snapshot`):**
  * Aktif proje klasörünü ayrı arka plan thread'inde, boyut uyarısı (`>2 GB`), hariç tutma filtresi (`.git`, geçici dosyalar) ve iptal/ilerleme göstergesiyle tarih-saat ve vardiya devir notlu ZIP/checkpoint olarak arşivler.
* **Protokol & Komut Kasası:**
  * Standart ASCII/TCP test dizileri, robot/PLC şablonları, sürücü hata kodları ve fabrika IP tabloları için 1-tık pano kopyalama.

#### Alt Rol B — Endüstriyel Tasarımcılar (Mekanik CAD / CAE / EPLAN)
* **CAD Sahne Çarkı (`Macro Ring`):**
  * `3D CAD (SolidWorks / NX / CATIA / Inventor)` + `2D Teknik Resim / EPLAN PDF` + `BOM Excel` + `Standart Parça Kataloğu` pencerelerini çoklu monitöre tek kısayolla (`Ctrl+Alt+L`) milimetrik dizer.
* **Endüstriyel `RAL + #HEX` Eyedropper & Mühendislik Hesaplayıcı (`ind_calc`):**
  * Mevcut ekran renk seçicisine en yakın **endüstriyel `RAL` renk kodu** eşleştirmesi eklenir (ör. `RAL 7035 Light Grey`, `RAL 2004 Pure Orange`, `RAL 5015 Sky Blue`).
  * Mini mühendislik başvuru popover'ı: hızlı birim dönüşümü (`mm ↔ inch`, `bar ↔ psi`, `Nm`), metrik diş/matkap çapı (`M3–M24`), temel `ISO 2768 / H7-g6` tolerans ve pnömatik silindir kuvvet hesabı.
* **CAD Focus / Workspace Cleanup:**
  * Ağır montaj dosyası açarken `EmptyWorkingSet` gibi zararlı bellek zorlamaları yerine yalnızca kullanıcının seçtiği gereksiz arka plan uygulamalarını güvenle kapatır veya minimize eder.

#### Alt Rol C — Teknik Satış, Teklif & Proje Mühendisleri
* **Client-Safe Pitch Mode (Allowlist Müşteri Sunum Kalkanı):**
  * Gizli pencereleri tahmin etmek yerine **allowlist (yalnız seçili sunum / 3D simülasyon / teklif pencereleri görünür)** mantığıyla çalışır; tek tıkla diğer tüm iç maliyet Excel tablolarını, yazışmaları ve bildirimleri güvenle gizler.
* **Cycle-Time (Takt Süresi), UPH & OEE Mini Hesaplayıcı (`ind_calc`):**
  * İstasyon çevrim süresinden (`sn/parça`) saatlik/vardiyalık üretim adedini (**UPH**) ve hedef OEE çıktısını toplantı anında saniyeler içinde hesaplar; standart ticari/teknik teklif klozlarını snippet kasasından tek tıkla kopyalar.

#### Yıldız Özellik — Industrial Field & Pitch Companion (Telefon / Tablet)
| Senaryo | Hedef Rol | Companion Akışı |
| --- | --- | --- |
| **Müşteri Saha Keşfi (`Site Survey Canvas`)** | Teknik Satış & Proje | Müşteri fabrikasında gezerken telefonla mevcut alanın fotoğrafını çeker; mevcut `QA Canvas` üzerinde parmakla ölçü, kolon, enerji/hava besleme noktalarını işaretleyip sesli/yazılı not ekler → laptoptaki proje klasörüne tarihli **Saha Keşif Kartı** olarak kaydedilir. |
| **İmalat & Montaj Revizyonu (`Design Revision Snag`)** | Mekanik / Elektrik Tasarımcı | Atölyede montaj sırasında uymayan flanş, delik veya kablo kanalı fotoğrafını çizerek işaretler → CAD masasına döndüğünde yapılacak revizyon kartı hazır bekler. |
| **Hücre İçi Mobil I/O & Punch-List** | Otomasyon & Devreye Alma | Laptop panodayken hücre içinde telefondan cihaz IP/port durumunu görür, test adımlarını tikler ve fotoğraflı açık nokta (Punch List) açar. |
| **Kablosuz Toplantı Sahne Kumandası** | Teknik Satış / Tasarım | Büyük ekrana bağlı laptoptaki `Macro Ring` sahnelerini (*"3D Yerleşim"*, *"Takt & ROI"*, *"Elektrik Şeması"*) telefondan tek dokunuşla değiştirir. |

---

### Kit 3: `Gamer & MMORPG Kit` (PC Gaming & Knight Online / MMO Odaklı)
**Anti-Cheat Dostu, Müdahalesiz Yaklaşım:** Sıfır DLL enjeksiyonu, sıfır bellek okuma (`ReadProcessMemory` yok), sıfır tuş/mouse makro enjeksiyonu (`SendInput` yok). *(Not: Çekirdek seviyesi anti-cheat'ler bazı oyunlarda pencere yakalamayı siyah kareyle kısıtlayabilir; bu durumlarda `Watchdog` yalnız süreç/pencere yanıt durumunu izler.)*

* **Otomatik "Game Sense" & Zero-Overhead Uyku Modu:**
  * Tam ekran oyun veya kayıtlı oyun `.exe`'si (`KnightOnLine.exe`, `cs2.exe`, `valorant.exe` vb.) aktifleştiğinde birincil monitörde dock kendini gizler ve arka plan taramalarını (`git`, `docker`, `ports`) durdurup CPU/GPU yükünü sıfıra indirir.
  * İkinci monitör bağlıysa dock otomatik olarak **2. monitöre "Streamer / Second-Screen HUD"** moduna geçebilir.
* **MMO Etkinlik & Boss Sayacı Widget'ı (`mmo_events`):**
  * Saatlik etkinlik takvimi (**JR, BDW, FT, Chaos, Bifrost, Lunar War, CSW** veya kullanıcı tanımlı özel takvimler) için dock'ta canlı geri sayım kapsülü (`JR · 08:42`).
  * Etkinlik başlangıcına 5 dk ve 1 dk kala dock üzerinde parlak uyarı şeridi (**Morphing Event Ribbon**) + hafif sesli uyarı + telefon Companion bildirimi.
  * Tek tıkla **Boss Respawn** ve **Genie / Magic Hammer / RPR / Pot** sayaçları.
* **Telefon Companion → "AFK Farm & Pazar Gözcüsü (AFK Watchdog)":**
  * **Telefondan Güvenli Pencere Anlık Görüntüsü (`Remote Window Snapshot`):** DirectX 11/12/Vulkan oyunlarda siyah ekran sorununu aşmak için **Windows Graphics Capture (WGC)** (fallback `PrintWindow`) üzerinden çalışır; yalnızca **kullanıcının açıkça seçtiği tek pencere (opt-in allowlist)**, `≤ 0.5–1 fps` hız sınırı ve masaüstünde canlı "Companion pencere izliyor" göstergesiyle paylaşılır.
  * **DC / Kapanma & Donma Alarmı:** İzlenen oyun penceresi kapanırsa veya `IsHungAppWindow` tetiklenirse Companion'a anında **"Oyun Kapandı / Yanıt Vermiyor!"** uyarısı gönderir.
* **Pazar & Parti Panosu (`Merchant Clipboard Vault`):**
  * Sık kullanılan `Buy` / `Sell` pazar metinlerini ve parti mesajlarını tek tıkla **Windows Panosuna (`Clipboard`)** kopyalar; oyunda sadece `Ctrl+V` yapılır (tuş simülasyonu yapmadığı için anti-cheat açısından risksizdir). Basit Farm Drop / Kazanç not defteri içerir.
* **Macro Ring (`0–8`) Oyun Sahneleri & Hızlı Ses Dengesi:**
  * `Slot 1: PK & Clan War` (Oyun + Discord/TS3 + ses dengesi) · `Slot 2: Genie Farm & 50/50 Medya` · `Slot 3: AFK Pazar & Düşük Güç`.

---

## 4. Veri Modeli & Kod Mimarisi Değişiklikleri (`src-tauri/` & `src/`)

### 4.1 Ayarlar & Veri Tipleri (`src/types/dock.ts` & `src-tauri/src/settings/mod.rs`)

```ts
export type WorkspaceKitId = "builder" | "industrial" | "gaming" | "hybrid";

export interface IndustrialTargetDevice {
  id: string;
  label: string;        // ör. "OP40 PLC"
  host: string;         // ör. "192.168.1.10"
  port?: number;        // ör. 102 | 502 | 4840 | 44818 | 1883
  protocol: "ping" | "modbus" | "s7" | "opcua" | "eip" | "mqtt" | "tcp";
}

export interface MmoEventPreset {
  id: string;
  name: string;         // ör. "JR", "BDW", "FT"
  times: string[];      // ["07:40", "22:40"] (yerel saat veya UTC+3)
  notifyMinutesBefore: number;
}
```

* **`DockSettings` Yeni Alanlar:**
  * `activeKit: WorkspaceKitId` (varsayılan `"builder"`)
  * `industrialTargets: IndustrialTargetDevice[]`
  * `clientPitchMode: boolean`
  * `mmoEventSchedule: MmoEventPreset[]`
  * `gameAutoSleep: boolean`
* **`WorkLayoutProfile` (`src-tauri/src/settings/layouts.rs`) Yeni Alanlar:**
  * `kitOverride?: WorkspaceKitId`
  * `enabledWidgetsOverride?: WidgetId[]` (sahne değiştirildiğinde aktif dock widget'larının otomatik değişmesini sağlar)

### 4.2 Eklenecek / Güncellenecek Dosyalar

| Katman | Dosya Yolu | Sorumluluk |
| --- | --- | --- |
| **Rust Widget** | `src-tauri/src/widgets/industrial.rs` | Aktif Ethernet NIC IPv4/subnet okuması, TCP port yoklama (`TcpStream::connect_timeout`, `350ms`), endüstriyel `RAL` yakın renk eşleştirme veya TS yardımcısı, vardiya ZIP/snapshot |
| **Rust Widget** | `src-tauri/src/widgets/gaming.rs` | Tam ekran / oyun `.exe` tespiti, pencere donma/kapanma izleme (`IsHungAppWindow`), Companion için güvenli pencere snapshot çıktısı |
| **Rust Server** | `src-tauri/src/companion/server.rs` | Yetkili Companion cihazları için `GET /api/companion/window-snapshot` (onaylı izlenen pencere görseli) ve saha keşif / revizyon notu etiketleme (`category: "site_survey" | "design_snag" | "qa"`) |
| **Frontend State** | `src/hooks/useDockState.ts` *(modüler store'lara bölünürken)* | Kit geçişi, sahneye bağlı widget override, `clientPitchMode` filtreleme, MMO geri sayım bildirimleri |
| **Frontend UI** | `src/components/DockSettings/KitSelectorBar.tsx` | Studio üst bandında & ilk kurulumda `Builder · Industrial · Gamer · Hybrid` seçici |
| **Frontend UI** | `src/components/DockWidgets/IndustrialPopover.tsx` | NIC IP, Hücre IP/Port Radarı, `RAL + #HEX` eşleştirme, Takt/UPH hesaplayıcı ve Client Pitch Mode kontrolü |
| **Frontend UI** | `src/components/DockWidgets/GamingPopover.tsx` | Etkinlik/Boss sayaçları, Merchant Clipboard panosu, Game Auto-Sleep durumu |
| **Companion UI** | `src/companion/CompanionApp.tsx` | `snapshot.activeKit` değerine göre 3 kartlı ana ekranı (`Builder` vs `Industrial Field & Pitch` vs `Gamer AFK Watchdog`) uyarlayan adaptif kabuk |

---

## 5. Web Sitesi (`veliq.online`) Görsel Yenileme, Geçişler & 3-Kit Vitrin Planı

### Faz W1 — Akıcı Geçiş & Hareket Sistemi ("Zero-Jank Motion")
1. **Ağır `motion/react` (~100 KB) & 53.7 KB Ölü CSS (`style.css`) + Kullanılmayan Tailwind v4 Temizliği:**
   * Prerender (`generate-routes.mjs`) sırasında sayfa başına `43 KB` `useLayoutEffect` uyarısı üreten `MemoryRouter + MotionConfig/AnimatePresence` yerine `StaticRouter` ve GPU-hızlandırmalı CSS/IntersectionObserver geçişleri (`0` SSR uyarısı).
   * `editorial.css` içine eksik olan alt sayfa yerleşim kuralları alınıp `style.css` ve Tailwind v4 zinciri kaldırılır.
2. **Yeni Hareket & Geçiş Dili (`prefers-reduced-motion` uyumlu):**
   * **Sayfa Girişi & Okuma İlerleme Çizgisi:** Sayfa geçişlerinde yumuşak çapraz fade + `translateY(10px) → 0` (`cubic-bezier(0.22, 1, 0.36, 1)`).
   * **Scroll Reveal & Stagger:** Her bölüm ve kart grubunda `60ms` aralıklı kademeli (`opacity + translateY`) açılış.
   * **Kayan Sekme / Kit Göstergesi (`Sliding Pill`):** Kit seçici ve Showcase sekmelerinde aktif arka planın kayarak hedef butona geçmesi.
   * **Macro Ring & Spatial Desk Morphing:** Seçili slota dönen **aktif yay (`active arc`)** animasyonu ve monitör şemasındaki pencere dikdörtgenlerinin `left / top / width / height` değerlerinin yeni düzene akıcı kayarak yerleşmesi (`Son nokta` / `Kodlama` gibi Türkçe karışıklıkların tamamen temizlenmesi).
   * **Atelier Studio Yüzey Morfu:** `Parchment ↔ Nocturne ↔ Timeline` ve duvar kağıdı renk geçişlerinde `400ms` yumuşak renk geçişi.
3. **Teknik & Görsel Temizlik:**
   * `website/index.html` içinde 465 KB'lık `social-card.png` yerine gerçek **`favicon.svg` (`658 B`)** kullanımı; `og:image:width` / `social-card` boyutlarının `1200×630` ile hizalanması; Cloudflare Web Analytics'in CSP ile uyumlu hale getirilmesi (`_headers`) veya kapatılması; `hydrateRoot` dev-mode koruması; `NotFound` (`noindex`) 404 rotası.

### Faz W2 — 3-Kit Canlı Senaryo Seçici & Güçlü Ürün Tanıtımı
1. **Hero Altı "3 Workspace Kits" Seçici Barı:**
   * `[ 01 · AI & Software Builders ]` · `[ 02 · Industrial Design, Sales & Automation ]` · `[ 03 · PC & MMORPG Gaming ]`
   * Seçilen kite göre aşağıdaki 4 etkileşimli alanın tamamı anında değişir:
     * **4 Dock Mimarisi & Morphing Ribbon Demosu:** `Split Islands` / `Monolith HUD` / `Kinetic Shelf` / `Editorial Mono` seçicisi + kit bazlı interaktif şerit (`AI Allow/Deny` · `PLC .10 Alert / Pitch Safe` · `JR 01:00 Alert`).
     * **Macro Ring (`0–8`) & Spatial Desk Blueprint:** Yazılımcı sahneleri / CAD+EPLAN+Devreye Alma+Sunum sahneleri / PK+Farm+AFK Pazar sahneleri.
     * **Telefon Companion Önizlemesi:** Onay/QA · Saha Keşif & Revizyon Çizimi + Sunum Kumandası · AFK Oyun Snapshot & Etkinlik Alarmı.
     * **Kategorili Widget Bento Galerisi:** 15+ aracın kit filtresiyle etkileşimli kartları.
2. **Güven, Mimari & Güncelleme Bandı ("Local-First, Verified & Auto-Updated"):**
   * Bulutsuz yerel SQLite, `HTTPS/WSS` tek kullanımlık bilet, DPAPI koruma, Xigncode/EAC/TISAX uyumluluğu ve imzalı Ed25519 **Tauri v2 Auto-Updater** (`veliq-releases`) anlatımı.
3. **Alt Sayfaların Güçlendirilmesi:**
   * `/features`, `/agent-center` (5 gerçek hook sağlayıcı + gerçek `dockctl` çıktıları), `/companion` (3 kit senaryosu), `/download` (`.exe` + `.msi` SHA-256 kopyala butonu & SmartScreen bilgilendirmesi).

### Faz W3 — Modüler Kod Mimarisi & Çift Repo Senkronu
* `website/src/main.tsx` monolitinin bölünmesi:
  * `src/data/routesMeta.ts` *(SEO & OG metadata tek kaynağı — hydration ezme bug'ının kalıcı çözümü)*
  * `src/data/kitsShowcaseData.ts` *(3 kitin tüm demo verileri)*
  * `src/components/` (`Topbar`, `Footer`, `ScrollReveal`, `KitSwitcher`, `ArchitecturePreview`, `RibbonDemo`, `WorkLayoutsCard`, `BentoWidgets`, `AtelierCraftShowcase`, `CompanionShowcase`)
  * `src/pages/` (`Home`, `Features`, `AgentCenter`, `Companion`, `Docs`, `Download`, `Changelog`, `Privacy`, `NotFound`)
* İndirme ikililerinin (`.exe`/`.msi`) `veliq-releases` GitHub Releases'a taşınarak `veliq` ve `veliq-website` Git repolarının şişmesinin kalıcı olarak durdurulması.

---

## 6. Revize Fazlı Uygulama Yol Haritası (Sprint Roadmap)

| Faz | Odak Alanı | Temel Çıktılar | Doğrulama & Bitiş Kriteri |
| --- | --- | --- | --- |
| **Faz 1** *(Tamamlandı)* | **Web Sitesi Altyapısı, Cloudflare Yayını & Docs Developer Bölümü** | `motion/react` + `style.css` temizliği, modüler `src/pages/` + `routesMeta.ts`, `veliq.online` Cloudflare Workers deploy, `install.ps1` + Docs Developer Kit | `npm run build` **0 hata**; `https://veliq.online/` + `/download` + `/docs` canlı `200 OK` |
| **Faz 2** *(Tamamlandı)* | **Masaüstü Çekirdek — `WorkspaceKit` & Sahneye Bağlı Dock** | `activeKit` ayarı (`builder \| industrial \| gaming \| hybrid`), `WorkLayout` içi `kitOverride` & `enabledWidgets` uyumu, modüler `src/kits/workspaceKits.ts`, Studio içi `KitSelectorBar` + Desk Studio profil kit seçici | `cargo test --lib` (yeni kit & layout testleri dahil) + `npm run build` yeşil; kit veya Macro Ring sahnesi değişince dock widget'larının otomatik güncellenmesi |
| **Faz 3** *(Tamamlandı)* | **Tek Dikey MVP — Industrial Hub Kit (Masaüstü & Companion)** | `industrial.rs` (NIC IP + ICMP-first / opt-in TCP `502/102/4840/44818/1883` radarı, `<=4` soket), `IndustrialPopover.tsx` (`RAL` renk + Takt/UPH/Birim/Kılavuz/Pnömatik + allowlist Client Pitch Mode) | `cargo test --lib` + `npm run build` yeşil; offline LAN güvenli, soket sınırı & arayüz kilitlenmemesi |
| **Faz 4** *(Tamamlandı)* | **Gamer & MMORPG Kit (Masaüstü & Companion)** | `gaming.rs` (Zero-Overhead Game Auto-Sleep + `IsHungAppWindow` watchdog + opt-in tek pencere 3sn limitli `/api/companion/window-snapshot`), `GamingPopover.tsx` (Etkinlik/Boss sayacı, AFK Watchdog, Merchant Clipboard Vault) | `cargo test --lib` (51/51) + tam ekranda arka plan polling duraklatma, 0 input/memory hook doğrulaması |
| **Faz 5** *(Tamamlandı)* | **3-Kit Web Vitrini (`W2`) & `v0.3.0` İmzalı Yayın** | 3-Kit interaktif vitrin (`KitShowcaseSection.tsx`), 18 widget Bento galerisi, `v0.3.0` imzalı NSIS/MSI kurucuları & `install.ps1`/SHA-256 güncellemesi | `veliq` + `veliq-website` build yeşil, imzalı `v0.3.0` `.exe`/`.msi`/`.sig` hazır |

---

## 7. Başarı Metrikleri
* **Web Sitesi (`veliq.online`):** Prerender çıktısında **0 SSR uyarısı**, tek kaynak `routesMeta.ts`, masaüstünde ve mobilde akıcı `60fps` geçişler ve ilk ziyaretçinin 10 saniyede hangi kitin kendisi için olduğunu anlaması.
* **Masaüstü Uygulaması:** Her kit açıkken dock üzerinde **en fazla 3–4 odaklı araç**; bağlama duyarlı sahne değişimiyle `Developer ↔ Industrial ↔ Gamer` dünyaları arasında sıfır görsel karmaşa.
* **Dağıtım:** Binary'lerin yalnızca `veliq-releases` üzerinde tutulduğu, tek komutla (`npm run release:publish`) imzalanıp tüm kullanıcı bilgisayarlarına ulaşan sürdürülebilir bir yayın hattı.
