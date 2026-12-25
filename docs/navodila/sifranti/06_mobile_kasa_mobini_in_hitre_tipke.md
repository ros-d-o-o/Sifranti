---
id: 06_mobile_kasa_mobini_in_hitre_tipke
naslov: Kasa & Mobile administracija — Prodajna mesta, MOBINI JSON, Hitre tipke, Tiskalniki in Vrste plačil
nivo: both
zasloni: mobile_prodajna_mesta, mobile_hitre_tipke, mobile_web_print, mobile_aktivacija
kljucne_besede: mobile, roskasa, kasa, mobini, hitre tipke, mize, tiskalniki, web print, aktivacija, vrste placil, nacplac, dodatki
vrstni_red: 60
---
# Kasa & Mobile administracija (`/moduli/mobile/*`)

## 1. Prodajna mesta, Mize in `MOBINI` (`/moduli/mobile/prodajna-mesta`)
- Urejanje `MOBILE_SETUP`, razporeda miz (`MOBILE_SETUP_MIZE`) in strukturirane matrike JSON parametrov **`MOBINI`** (vključno s skupinskim brisanjem ključa).
- Vsi klasični šifranti blagajne so v skupini **Kasa & Mobile**: *Vrste plačil (`NACPLAC`)*, *NP Makro*, *Dodatki za POS (`DODATKI`)*, *Tiskalniki (`POSPRINTER`)* in *Vrste tiskalnikov*.

## 2. Vizualni urejevalnik Hitrih tipk (`/moduli/mobile/hitre-tipke`)
- Omogoča oblikovanje mrež `5x5`, `6x6` ali `7x5` v 38 barvah po prodajnem mestu in skupinah.

## 3. WEB print test in (De)aktivacija naprav
- **WEB print (`/moduli/mobile/web-print`)** izvede SOAP test tiskanja neposredno na izbran mrežni POS tiskalnik.
- **(De)aktiviraj napravo (`/moduli/mobile/aktivacija`)** prikaže status aktivnosti (`A`/`N`) in zadnje zabeležene verzije APK/EXE na napravah.
