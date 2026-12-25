---
id: 04_ceniki_paketi_quick_edit_in_marze
naslov: Prodajni ceniki, Paketi (CENIKVR_VR), Quick Edit, Faktor cen, Po artiklu in Kalkulacija marže
nivo: both
zasloni: ceniki_list, ceniki_aktivni, cenik_detail, cenik_vr_edit, cenik_po_artiklu, cenik_kalkulacija
kljucne_besede: cenik, ceniki, aktivni ceniki, quick edit, faktor, kopiranje cenika, paket, cenikvr_vr, po artiklu, kalkulacija, marza, food cost
vrstni_red: 40
---
# Prodajni ceniki in Kalkulacije (`/moduli/ceniki`)

## 1. Pregled in kopiranje cenikov
- **Aktivni ceniki (`/moduli/ceniki/aktivni`)** prikažejo zadnji veljavni cenik za vsako aktivno stroškovno mesto (`STRM`) na izbrani datum.
- Z gumbom **📋 Kopiraj cenik** (ali prek AI pomočnika) skopirate celoten cenik (`CENIKGL`, `CENIKVR` in `CENIKVR_VR`) na novo stroškovno mesto/datum z opcijskim cenovnim faktorjem (npr. `1.05` za +5 %).

## 2. Hitri Quick Edit in Masovni % Faktor cen
- V odprtem ceniku kliknite **`⚡ Quick Edit`** za neposredno urejanje `PLU`, `Cena 1` in `Cena 2` kar v tabeli, nato potrdite z **`💾 Shrani Quick Edit`**.
- Z gumbom **`% Faktor cen`** preračunate cene celotnega cenika ali samo izbrane skupine `NIVO1`/`NIVO2` oz. iskalnega niza za poljuben faktor in zaokrožitev (npr. na 2 decimalki).

## 3. Ceniki po artiklu (`/moduli/ceniki/po-artiklu`)
- Izberite en artikel (`F2`) za prikaz njegovih cen čez vsa aktivna prodajna mesta (`STRM`). Označite želene cenike in jim z enim klikom nastavite novo enotno `Ceno 1` ali `Ceno 2`.

## 4. Kalkulacija marže in Food Cost (`/moduli/ceniki/:id/kalkulacija`)
- Primerja neto prodajno ceno (brez DDV) z nabavno ceno normativa (`ARECEPT`) ali skladišča (`MATE_NCENE_GL`).
- Rdeče označi negativne marže, rumeno pa artikle z visokim *Food Cost* (`> 40 %`).

## 5. Paketna sestava (`CENIKVR_VR`)
- V urejanju vrstice cenika lahko artiklu s `PAKET > 0` dodajate sestavine izključno iz **istega cenika** (ne-paketni artikli, obvezen `IZVOR_STRM_ID <> 0`). Gumb **Sum** prenese seštevek sestave v ceno paketa.
