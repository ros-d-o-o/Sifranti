---
id: 05_jedilni_listi_boni_bazen_in_kadris
naslov: Jedilni listi, Slabitev bonov, Bazenske karte in Kadris (4. pot) uvoz osebja
nivo: both
zasloni: jedilni_listi, boni_slabitev, bazen_karte, kadris_uvoz, delovni_nalogi, likvidacija_vzorci, lojalnost_shema, narocila_storitve
kljucne_besede: jedilni listi, polnjenje, granulacija, boni, slabitev, bazen, karte, kadris, 4pot, delovni nalogi, likvidacija, lojalnost
vrstni_red: 50
---
# Operativni moduli v ROS Web Šifrantih

## 1. Jedilni listi (`/moduli/jedilni-listi`)
- Dnevni vnos obrokov po `STRM` in datumu, polnjenje iz receptur, osveževanje nabavnih cen na 5 načinov, **Polnjenje Od–Do** ter **Izpis naročila s sestavo** (rekurzivna granulacija vseh surovin).
- Zaklenjenih jedilnikov (`ZAKLENJENO = 2` ali starejših od `stdninazaj` dni) ni mogoče spreminjati.

## 2. Darilni boni — Slabitev (`/moduli/boni-slabitev`)
- 4 zavihki nad `DBRECEPC.BONI`: *Saldo*, *Stanje*, *Zgodovina* in *Simulacija* (pripravi poročilo pred knjiženjem). Knjigovodska oslabitev zapadlih bonov (`SDATUM`/`SSALDO`) zahteva potrditev.

## 3. Bazenske karte (`/moduli/bazen`)
- Upravljanje vrst kart `1..6` (`BAZENKARTE`), nalaganje fotografije, serijsko generiranje kart `Od..Do`, paketni reverz in tisk kartice s črtno kodo **Code128B**.

## 4. Kadris — Uvoz osebja 4. pot (`/moduli/kadris-uvoz`)
- Naložite CSV datoteko iz Kadris/4. pot (samodejna detekcija `CP1250`/`UTF-8`), preglejte primerjalno diff tabelo (vključno s konflikti kartic `KARTICA_ID` in `#4P` deaktivacijami) in izvedite povratni izvoz *ROS → 4Pot*.
