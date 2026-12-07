# CoinCollect · Final production readiness

## Güncel aday · Universal Rewards 3.12.0-rc

**Polygon mainnet NO-GO.** V3.12 ledger 17.110 bayt. Owner, Operator ve token bazlı kümülatif harcama yetkileri tek bir on-chain otoritede uygulanır. Treasury tahsisleri ve swap giriş tutarları limiti düşürür. Mevcut bütçeyle yapılan replenishment ikinci kez ücretlenmez. Eski deployment kayıtları kendi ABI ve yetki modelleriyle kullanılabilir.

- Kontrat adayı `3eecfe7194ce275c7fc913e882304dbef9c807bd`. [V3.12 kontrat CI](https://github.com/Coin-Collect/coincollect-smart-contracts/actions/runs/47791460234)
- Frontend pairing girdisi `scripts/v312-release-lock.json`. Anahtar ve cüzdan oturumu paylaşmadan kullanılacak arayüzler, deployment sırası ve izin matrisi kontrat dokümanında. [V3.12 Operator Access](https://github.com/Coin-Collect/coincollect-smart-contracts/blob/3eecfe7194ce275c7fc913e882304dbef9c807bd/projects/universal-rewards-v3/V3.12-OPERATOR-ACCESS.md)
- Üretim öncesi bağımsız denetim, onaylı Owner adresi, yetki devri provası, token ve rota incelemesi, MetaMask ve WalletConnect kabulü ve açık yayın onayı gerekiyor.
- Korunan yerel RPC yanıt vermedi. Kabul koşuları GitHub CI'ın izole fixture zincirlerini kullanıyor. Mevcut deployment ağına yeni aday kurulmadı.

## Önceki V3.10 yayın kaydı

7 Aralık 2026 · Universal Rewards `3.10.0-rc`

**GO — bağımsız denetime teslim. NO-GO — Polygon mainnet yayını.** Yayın adayı V3.10. Yetkili production dağıtım planı, bağımsız denetim, cüzdan kabulü ve operasyon onayları açık.

## Başlangıç ve sürüm eşleşmesi

| Kapsam | Başlangıç | Aday ve kanıt |
| --- | --- | --- |
| Frontend kodu | `e1292948243b969cc05717a1612e752e6beed13f` · [4/4 CI](https://github.com/Coin-Collect/coincollect-frontend/actions/runs/45449712891) | `798383acf1d8d0735ae20c4b1bf5e460335dc9c1` · [kod adayı CI](https://github.com/Coin-Collect/coincollect-frontend/actions/runs/47769213159). Raporu içeren dal başının [kendi CI kaydı](https://github.com/Coin-Collect/coincollect-frontend/actions/workflows/universalRewardsV3.yml?query=branch%3Apool-management) son kabul kaynağıdır. |
| Kontratlar | `404b869a570814cf097fdd65cafb5cb4753a4baa` · [7/7 CI](https://github.com/Coin-Collect/coincollect-smart-contracts/actions/runs/45411558235) | `6651774ace1fad8b3c32ac8d028d229f4c9fa5dd` · [kontrat CI](https://github.com/Coin-Collect/coincollect-smart-contracts/actions/runs/47768584825) |
| Canlı uygulama | Vercel `coincollect`, production `main` · `3a2950ab053552edd2ff93b59c085f79e274c0ee` | `app.coincollect.org` aynı release üzerinde. V3 Studio, katalog ve yeni RPC uç noktası bu canlı sürümde 404. [Vercel kaydı](https://vercel.com/coin-collect-team/coincollect/9j3BTpba3cj5yhAX5MW4gS1rQB1M) |
| Kontrat `main` | `221e2ceb985747b1ba096d64d50ed43ce5c1fab2` | Yayın çalışması `pool-management` üzerinde yürütüldü. |

İki `main` dalının başı başlangıç kontrolünde `pool-management` geçmişindeydi. Yayın adayının eşleşmesini `scripts/v310-release-lock.json` ve frontend CI'ın `v310-audit-pairing` çıktısı belirler. `standard-input.json` SHA-256 değeri `bf0053a06db21544d75744dfa654dc9277bb7fbec4c8799739ad227e34bee3ce`. Release manifesti SHA-256 değeri `845baff3cdcc6d018cf4e56436b6cf4b69d57253498485bed6afb6a942007790`. Bu iki dosya ve ledger ABI özeti dondurulmuş V3.10 ile eşleşti.

## Tamamlanan çalışma ve güvenlik bulguları

| Durum | Bulgu ve giderim |
| --- | --- |
| PASS | Güncel Yarn taraması `cross-spawn` üzerinden bir kritik ve iki yüksek önem dereceli yeni advisory buldu. 6.x için `6.0.8`, 7.x için `7.1.1` kilitlendi. Frozen install ve aynı audit gate geçti. Önce 1 kritik, 37 yüksek. Sonra 0 kritik, 35 yüksek. Mevcut istisna dışında production kökünde yüksek bulgu kalmadı. [Kritik bulgu](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [Yüksek bulgu](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) · [Yüksek bulgu](https://github.com/advisories/GHSA-w3gc-668g-rf8f) |
| PASS | Polygon RPC, HTTP 200 içindeki kota hatasına yedek sağlayıcıyla yanıt veriyor. Yanlış zincir kimliğini reddediyor. Geçerli hata ve kısmi okuma sonuçlarını koruyor. Regresyon testleri yedek sağlayıcıyı, eşleşen batch kimliklerini ve kota dolduğunda kısmi sonucu doğruluyor. [EIP-1474](https://eips.ethereum.org/EIPS/eip-1474) |
| PASS | Vercel preview, development ve hedef bilgisi eksik Vercel ortamlarında Polygon executor üretim bayrakları verilse bile kapalı. Test yalnız production hedefinin hazır durum yanıtını verebildiğini ve probe'un otomasyon başlatmadığını doğruluyor. |
| PASS | Uygulama adayının token staking ekranındaki “High APR, low risk” ifadesi kaldırıldı. Görünüm, gezinme ve hesaplama aynı bileşenleri kullanıyor. |
| PASS | Salt okunur kontrat doğrulayıcısı onaylı blok hash'ini, yedi çekirdek kontratın exact runtime hash'ini, kütüphane bağlarını ve ledger–Treasury–planner–registry ilişkilerini kontrol ediyor. Polygon fork testi doğru yapılandırmayı kabul etti. Hatalı zincir, blok hash'i, governor ve kütüphane hash'i reddedildi. [Polygon fork kanıtı](https://github.com/Coin-Collect/coincollect-smart-contracts/actions/runs/47768584825/job/146459367702) |
| FAIL | Canlı `main` kilit dosyasında `next@14.2.13` ve toplam 13 benzersiz kritik advisory eşleşmesi var. Bunlar sürüm ve bağımlılık yolu bulguları. Vercel, middleware advisory'si için barındırdığı sürümlerde otomatik koruma bildirmiştir. Aday `next@16.4.6` ile sıfır kritik advisory verdi. Canlı sürümün değişmesi ayrı üretim onayı gerektiriyor. [Next.js advisory](https://github.com/vercel/next.js/security/advisories/GHSA-f82v-jwr5-mffw) |
| BLOCKED | Web3Modal Wallet içindeki Zod v3 için kalan yüksek production istisnası mevcut. Yamalanan sürüm dalı `4.6.6` ile başlıyor. Wallet paketinin güncel 5.x yayını da Zod v3'e bağlı. Çözüm veya kanıtlı risk kararı gerçek WalletConnect oturumu ve bağımsız değerlendirme gerektiriyor. [Mevcut istisna kaydı](docs/universal-rewards-v362-dependencies.md) |
| BLOCKED | Kontrat araç zinciri npm audit'inde 14 düşük riskli bulgu var. Production signing iş akışında bu araçları gerçek anahtarlarla kullanmadan önce ayrı imzacı prosedürü ve araç sürümü onaylanmalı. Ethers major geçişi araç API'lerini ve dondurulan lockfile'ı değiştireceği için bu adaya alınmadı. |

## V3.11 değerlendirmesi ve kontrat kapsamı

İki reponun dalları, stash kayıtları ve bağlı kontrat worktree'sinde ayrı V3.11 kaynak veya commit bulunmadı. V3.3 toplu işlem denemesi ve Direct Treasury worktree'sindeki yerel dosyalar ayrı kaldı. Test amaçlı derleme ölçümleri izole dosyalarda yapıldı.

| Derleme | Ledger runtime | Durum |
| --- | ---: | --- |
| V3.7 RC | 24.341 bayt | PASS · kayıtlı paket |
| V3.8 ve V3.9 RC | 24.389 bayt | PASS · paylaşılan ledger uygulaması |
| V3.10 RC | 24.538 bayt | PASS · EIP-170 sınırına 38 bayt |
| V3.10 optimizer `runs=0` denemesi | 24.538 bayt | Aynı boyut |
| Linked-library tahakkuk denemesi | 24.302 bayt | 236 bayt kazanç. ABI eşleşti. Davranış ve gas eşdeğerliği kabul edilmedi. |

18 KiB altı hedefi bu dar değişiklikle erişilebilir görünmüyor. Daha kapsamlı ayrım, ödül checkpoint ve tahakkuk akışlarının storage erişimini ve gas maliyetini değiştirir. V3.10 kaynak, derleyici girdisi, ABI ve bytecode'u sürümde tutuldu. [EIP-170](https://eips.ethereum.org/EIPS/eip-170) · [Derleme ve denetim paketi](https://github.com/Coin-Collect/coincollect-smart-contracts/blob/6651774ace1fad8b3c32ac8d028d229f4c9fa5dd/projects/universal-rewards-v3/V3.10-audit-handoff.md)

## Production kabul matrisi

| Kriter | Sonuç | Kanıt veya açık koşul |
| --- | --- | --- |
| Frozen install, TypeScript, lint, unit, production build | PASS | Frozen Yarn ve npm install, yerel frontend full test ve tip kontrolleri. [Başlangıç build'i](https://github.com/Coin-Collect/coincollect-frontend/actions/runs/45449712891) · [Aday matrix ve build](https://github.com/Coin-Collect/coincollect-frontend/actions/runs/47769213159) |
| Kontrat unit, muhasebe, seeded property ve invariant kontrolleri | PASS | Reward/Treasury rezervleri, payout, rounding, solvency, 1.024 NFT ölçeği, ERC-20 callback ve fee/allowance davranışı, yetki ve pause, claim, recovery ve NFT sahipliği kontrolleri. [Kontrat test işi](https://github.com/Coin-Collect/coincollect-smart-contracts/actions/runs/47768584825/job/146459367925) |
| Polygon V3 ve V2 fork | PASS | Pinli Polygon state üzerinde doğrudan ve iki bacaklı Treasury swap, gözlem ve fiyat kontrolleri. V2 fabrika, iki koleksiyon, iki ödül, kısmi çıkış ve emergency recovery. [V3 swap testi](https://github.com/Coin-Collect/coincollect-smart-contracts/actions/runs/47768584825/job/146459367702) · [V2 lifecycle](https://github.com/Coin-Collect/coincollect-frontend/actions/runs/45449712891/job/138643105190) |
| V3 tarayıcı ve ABI eşleşmesi | PASS | Frozen, V3.6 ve V3.10 fixture kabulünde Studio, direct/managed NFT, Start now ve ileri tarih, batch, claim ve recovery. Tam derleyici girdisi ve ABI için `v310-audit-pairing` artefaktı. [Tarayıcı matrix](https://github.com/Coin-Collect/coincollect-frontend/actions/runs/47769213159) |
| Canlı giriş ve masaüstü/mobil duman testi | PASS | 1440 ve 390 px Chrome ile landing bağlantısı, swap, liquidity, token pool, farm, NFT katalog, claim ve profil yüzeyi açıldı. Swap'ta cüzdan seçici açıldı. Mint bağlantısı koleksiyon kataloğuna ulaştı. İşlem makbuzları bu kontrolden ayrı. [Landing](https://coincollect.org/) · [Uygulama](https://app.coincollect.org/) |
| Gerçek cüzdan ve bütün ürün yolculukları | BLOCKED | Gerçek MetaMask ve WalletConnect masaüstü/mobil imza ve makbuzları, token swap/LP/stake/farm, NFT mint, gaz yetersizliği, bağlantı kopması, reddi ve işlem başarısızlığı gerçek test profiliyle tamamlanmalı. V3 fixture tarayıcı kontrollü EIP-1193 sağlayıcısıyla kapsama sağlıyor. |
| Yanıltıcı kazanç ifadeleri | FAIL | Aday uygulamada token staking başlığı düzeltildi. Canlı `coincollect.org` ayrı Vercel projesinde “risk-free staking” iddiasını hâlâ gösteriyor. Landing içeriği ile tüm ekonomi göstergelerinin yayın onayı açık. [Canlı landing](https://coincollect.org/) |
| Korunan test zinciri ve pozisyonlar | BLOCKED | `npm run fork:status`, `127.0.0.1:49379` için erişim yok dedi. Studio `3028` portu da kapalı. Disk kaydındaki 244 ve 366. blokların hash'leri ile üç ledger ve üç Treasury'nin runtime hash'leri salt okunur hesapla eşleşti. Son zincir üstü doğrulama blok 366'da 12 havuz ve 64 pozisyon kaydını kapsıyordu. [Dağıtım doğrulaması](docs/universal-rewards-v310-acceptance.md) |
| Polygon `137` production | BLOCKED | Fork kabulü geçti. Production core adresleri, runtime hash'leri, multisig sahipleri ve eşik, token izinleri, adapter/router/pair kimlikleri, rezervler ve güncel TWAP için imzalı plan gerekiyor. Fixture adreslerinin production kullanımı onaylanamaz. |
| Base `8453` ve Arbitrum `42161` production | BLOCKED | Uyumluluk kodu duruyor. Bu sürümde V3 settlement için production desteği Polygon ile sınırlı. Bu ağların ayrı RPC, deployment, sahiplik ve operasyon kabulü yapılmadı. |
| Production RPC ve fallback | BLOCKED | Adayın timeout, rate-limit ve yanlış ağ davranışı test edildi. Aday henüz Vercel production üzerinde değil. Onaylı production sağlayıcısı, rate limit bütçesi ve bağımsız RPC ile checkpoint karşılaştırması gerekiyor. |
| Secrets ve deployment ortamı | BLOCKED | Vercel proje metadata'sı Node 22 ve `main` kaynaklı READY production sürümü gösterdi. V3 production ayarları, executor ve CRON_SECRET için onaylı envanter yok. İnceleme secret değerlerini istemedi ve üretim ayarlarını değiştirmedi. |
| Otomasyon, monitoring, rate limit ve rollback | BLOCKED | Studio birden fazla ledger seçiyor. Worker bir yapılandırılmış ledger işliyor. Eski pool'lar için ayrık çalışma takvimi, concurrency ve gas bütçesi, provider rate limit, log/alert teslimi, pause/signer provası ve rollback tatbikatı gerekiyor. |
| Bağımsız denetim ve yayın onayı | BLOCKED | Bu çalışma iç inceleme ile aday/kanıt paketini hazırlıyor. Harici denetçi raporu, düzeltme kanıtı ve proje sahibinin ayrı merge, deploy ve fonlama onayı bekleniyor. |

## Yayın sırası ve insan onayları

1. Denetçiye iki commit, `v310-audit-pairing`, V3.10 Solidity paketi, Polygon fork makbuzları ve bu raporu ver. Denetim bulgularını kapat ve aynı girdilerle kabulü tekrarla. İki repo için eşleşen release tag planı `universal-rewards-v3.10.0` ve `coincollect-v3.10.0`. Tag'ler onaydan sonra yayımlanır.
2. Üretim operatörü ve multisig imzacıları Polygon manifestini ve varlık politikasını onaylasın. Yürütme planında önce kütüphaneler, registry ve planner, sonra ledger ve Treasury yer alır. Treasury bağlandıktan sonra salt okunur doğrulayıcıyı iki Polygon RPC ile çalıştır. Managed adapter, token, route ve TWAP listesini ayrı onayla. Mevcut V2 ve önceki V3 adreslerini üretim kayıtlarında koru.
3. Operatör Vercel production environment ve executor secret kapsamını onaylasın. Aday preview'da masaüstü ve mobil gerçek cüzdan kabulünü tamamla. Eski ledger otomasyonunu ve claim erişimini canary ile doğrula. Ortak yerel ortam için node veya state değiştiren kurtarma müdahalesinden önce ayrı onay gerekir.
4. Son SHA'lar ve CI yeşilken proje sahibi merge ve production yayını açıkça onaylasın. Önce onaylı adreslerle salt okunur katalog ve pool sayfalarını doğrula, sonra işlem yazımlarını ve bağımsız bir aşama olarak otomasyonu aç. Signer işlem özetini ve gas bütçesini her aşamada doğrulasın.
5. Sorunda önceden doğrulanmış frontend deployment'a dön ve etkilenen otomasyonu durdur. İmzacı onayıyla ilgili Treasury/purchase pause işlemini uygula. Eski ledger, pozisyon ve claim erişimi kullanılabilir kalır. Zincir ve uygulama gözlemlerini doğruladıktan sonra yeniden aç.

## Dal arşivleme planı

Frontend `codex/check-rpc-project-url-usage`, `codex/create-onboarding-hero-section-design`, `develop` ve `feature/w` başlarının commit'leri aday dalından erişilebiliyor. `codex/make-profile-page-display-nfts-correctly` için bir benzersiz merge commit'i var. Önce merge içeriğini ve açık PR bağımlılıklarını incele, ardından gerekirse koruma etiketi veya arşiv ref'i oluştur. Kontrat `codex/direct-treasury-rewards` başı aday geçmişinde. Worktree'de yerel dosyalar olduğundan önce ayrı Git dışı yedek ve dosya doğrulaması gerekiyor. Dallar ve worktree'ler bu çalışma sırasında korundu.
