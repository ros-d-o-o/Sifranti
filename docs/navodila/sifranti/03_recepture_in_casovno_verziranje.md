---
id: 03_recepture_in_casovno_verziranje
naslov: Normativi in Recepture (GRECEPT/ARECEPT) ter časovno verziranje RecepturePoCasu
nivo: both
zasloni: recepture_list, receptura_detail
kljucne_besede: recepture, normativi, arecept, grecept, recepturepocasu, zaklenjeno, scd2, rekalkulacija, po firmah
vrstni_red: 30
---
# Normativi in Recepture (`/moduli/recepture`)

## 1. Dodajanje in urejanje sestavin
- Odprite recepturo in dodajte sestavine (`NIVO4_ID` + količina). Sistem samodejno prepreči neposredno in križno rekurzijo (artikel ne more vsebovati samega sebe).
- Z gumbom **Rekalkulacija cen** preračunate nabavne cene sestavin iz `MATE_NCENE_GL` za izbrano skladišče (`SKLADSTRM`).

## 2. Časovno verziranje (`RecepturePoCasu` / SCD Type 2)
- Kadar je v `SIFRANTIINI` vklopljen parameter `Obdelujem recepture po FIRMAH in DATUMU = 1`:
  - Sistem bere datum zaklepa materialnega poslovanja (`ZAKLEPANJE` za `ProjektIdMaterialno`).
  - Ob **spremembi količine ali sestavine** na že zaklenjenem obdobju se stara verzija samodejno arhivira (`VELJA_DO = ZAKLENJENO`), nova verzija pa dobi `VELJA_OD = ZAKLENJENO + 1`.
  - Ob **brisu** zaklenjene sestavine se ta ne izbriše fizično, temveč se zapre z `VELJA_DO = ZAKLENJENO` (*soft-close*).
  - Zgodovinskih zapisov (`VELJA_DO IS NOT NULL`) ni mogoče spreminjati ali brisati.
- Funkcija **Po firmah** skopira vrstice recepture v vse destinacije (`DESTINACIJE`), kjer ta receptura še nima vnosov.
