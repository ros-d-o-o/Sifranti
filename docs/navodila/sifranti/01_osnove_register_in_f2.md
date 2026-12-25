---
id: 01_osnove_register_in_f2
naslov: Osnove ROS Web Šifrantov, Centralni register, F2 iskalniki in filtri
nivo: both
zasloni: home, register, sifrant_grid
kljucne_besede: register, f2, filter, iskanje, izvoz, excel, csv, partnerji, vies, firma
vrstni_red: 10
---
# Osnove ROS Web Šifrantov

## 1. Centralni register in levi meni
- **Levi meni** združuje vse šifrante in kompleksne module glede na vaše pravice (`PRIORITETE_*`).
- **Centralni register (`/register`)** prikaže vseh **74+ enotabelnih šifrantov** v 10 kategorijah (Splošni, Artikli/NIVO, Nabava, Fakture, CRM, Kasa & Mobile, Lojalnost, Likvidacija, Delovni nalogi, Boni).
- V zgornji vrstici lahko (če imate več podjetij) preklopite **aktivno firmo (`🏢`)**.

## 2. Iskanje in stolpčni filtri v tabelah
- Pod glavami stolpcev vsake tabele so vnosna polja `🔍...`.
- Iskanje je **neobčutljivo na šumnike** (`c` najde `č`, `s` najde `š`, `z` najde `ž`) in se ohrani med osveževanjem strani (`sessionStorage`).
- Pritisnite `Esc` v polju za izbris enega filtra ali kliknite **`✕ Briši filtre`** nad tabelo.

## 3. Univerzalni F2 iskalniki in EU datumi
- Pri vsakem polju z oznako **F2** pritisnite tipko `F2` ali kliknite gumb `F2`. Fokus se samodejno postavi v iskalno polje, z `↑/↓` in `Enter` izberete zapis, z `Esc` pa zaprete modal.
- Vsa datumska polja uporabljajo izključno EU obliko **`dd.mm.yyyy`** (podprt je hitri vnos `d.m.`, `ddmmyyyy` ter tipki `↑/↓` za ±1 dan).

## 4. Partnerji — EU VIES in AI kontrola duplikatov
- Pri dodajanju ali urejanju partnerja (`/sifranti/partnerji`) kliknite **`🇪🇺 Preveri EU VIES (DDV)`** za takojšnjo preverbo EU davčne številke in samodejni prenos naziva/naslova v prazna polja.
- Kliknite **`✨ AI Preveri duplikate`**, da sistem pred shranjevanjem opozori na morebitnega obstoječega dvojnika.
