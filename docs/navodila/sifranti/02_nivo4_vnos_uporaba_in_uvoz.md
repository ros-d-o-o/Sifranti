---
id: 02_nivo4_vnos_uporaba_in_uvoz
naslov: Artikli NIVO4 — Kompleksni vnos, AI predlog NIVO3, Kje se uporablja (Where-Used) in Excel uvoz
nivo: both
zasloni: nivo4_vnos, nivo4_uporaba, nivo4_uvoz, sifrant_grid
kljucne_besede: nivo4, nov artikel, nivo3, kaskada, duplikati, where-used, kje se uporablja, uvoz excel, csv, konsignacija, zaklep
vrstni_red: 20
---
# Artikli NIVO4: Vnos, Uporaba in Uvoz

## 1. Pravilni vrstni red vnosa novega artikla (`/moduli/nivo4/vnos`)
1. Vpišite **Naziv artikla** ali najprej izberite **NIVO3 (`F2`)**.
2. Če niste prepričani v skupino, kliknite **`✨ AI Duplikati & NIVO3`** — AI preveri podobne obstoječe artikle in predlaga najprimernejšo skupino `NIVO3`. S klikom na **Uporabi NIVO3** se samodejno napolnijo `NIVO2`, `NIVO1`, tarifi DDV, enota mere, konti in predlog proste šifre `NIVO4_ID` (po pravilih `ModelKrka`, `AiNivo4Single` ali `Nivo4izNivo3`).
3. Za naslednjo prosto šifro v okviru istega `NIVO3` pritisnite **`F9`**.
4. Pri urejanju artikla, ki že ima promet v `MATE_VR` ali `RACPOZIC`, so zaklenjena polja *Enota mere*, *Receptura*, *Akciza* in *Penzionski obrok*.

## 2. Kje je artikel uporabljen — Where-Used (`/moduli/nivo4/uporaba`)
- Pred deaktivacijo ali zamenjavo artikla odprite **`🔍 Kje se uporablja`** (iz seznama NIVO4 ali z obrazca artikla).
- Na 4 zavihkih vidite vse **recepture (`ARECEPT`)**, **prodajne cenike (`CENIKVR`) in pakete (`CENIKVR_VR`)**, **jedilne liste (`JEDILNI_VR`)** ter **črtne kode (`NIVO4BAR`) / `NIVO4A`**, kjer artikel nastopa, z možnostjo izvoza v CSV (`CP1250`).

## 3. Uvoz artiklov iz Excela ali CSV (`/moduli/nivo4/uvoz`)
1. Prenesite vzorčno predlogo **`📥 Prenesi Excel predlogo (.xlsx)`**.
2. Naložite `.xlsx`/`.csv` datoteko ali prilepite CSV vsebino in kliknite **Pripravi predogled in validacijo**.
3. Sistem preveri poslovna pravila za vsako vrstico posebej (`INSERT` vs `UPDATE`), šele po vašem kliku na **Potrdi in uvozi** pa zapiše veljavne vrstice v `NIVO4`.
