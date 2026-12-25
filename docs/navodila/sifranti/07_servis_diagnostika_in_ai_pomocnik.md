---
id: 07_servis_diagnostika_in_ai_pomocnik
naslov: Diagnostični servis, Prenosi (Storitve recepcije / GIS-HIS) in uporaba AI pomočnika
nivo: advanced
zasloni: servis_center, home
kljucne_besede: servis, diagnostika, kontrola receptur, auto create, tarife, plu, neaktivni, prenos, storitve, gis his, ai pomocnik
vrstni_red: 70
---
# Diagnostični servis in AI pomočnik

## 1. Diagnostika in popravki (`/moduli/servis`)
Vsaka obdelava najprej izračuna točno število odkritih nepravilnosti in pred izvedbo zahteva potrditev:
- **Auto Create Recepture:** ustvari manjkajoče glave `GRECEPT` za artikle s `SIFRA_RECEPTURE > 0`.
- **Kontrola receptur (`ARECEPT`):** odkrije in odstrani samorekurzije ter sirote (neobstoječe `NIVO4_ID`).
- **Osveži Cenik (`PLU / NIVO1-2`):** uskladi `PLU`, `NIVO1_ID` in `NIVO2_ID` v `CENIKVR` iz `NIVO4`.
- **Neaktivni `NIVO4` v cenikih:** počisti artikle z `V_UPORABI = 2` iz `CENIKVR`.
- **Tarife `NIVO4` iz `NIVO3`:** uskladi prodajno in nabavno DDV tarifo na artiklih glede na njihovo skupino `NIVO3`.
- **Prenos `NIVO4 → Storitve recepcije` in `GIS → HIS`:** varen prenos manjkajočih gastro artiklov v `DBRECEPC.STORITEV` (vrsta 8) in predogled cenika za HIS.

## 2. AI Pomočnik (Desni predal + Glasovni ukaz)
- **Lokalni filter:** Ko ste na tabeli, napišite npr. *"filtriraj kava"* ali *"počisti filter"*.
- **Analitika:** *"Kje vse se uporablja artikel 105?"*, *"Analiziraj maržo tega cenika"*, *"Primerjaj cene artikla 105 čez vse aktivne cenike"*, *"Preveri kontrolo receptur"*, *"Preveri davčno SI12345678 v VIES"*.
- **Kontrola duplikatov Partnerjev (`/sifranti/partnerji`):** Gumb `✨ AI Iskanje duplikatov` v zgornji vrstici (skeniranje baze) in gumb `✨ AI Preveri duplikate` v oknu za vnos/urejanje. Primerja `NAZIV`, `NAS_ULICA`, `NAZIVPOSTA`, `DAVCNAST` in `DAVCNASTSKUPINA`. Če je `DAVCNAST` enaka in je `DAVCNASTSKUPINA` prazna (`NULL`), je zapis **100 % zagotov duplikat**.
- **Kontrola duplikatov Gostov (`/sifranti/gosti`, tabela `DBRECEPC.GOST`):** Gumb `✨ AI Iskanje duplikatov` v zgornji vrstici in `✨ AI Preveri duplikate gosta` v oknu za vnos/urejanje. 100 % zagotov duplikat: enak `ID_OS_DOK` ali enak `PRIIMEK + DAT_ROJSTVA`; AI dodatno primerja `IME`, `SPOL`, `PRIIMEK`, `NAS_ULICA`, `NAS_KRAJ` in `EMAIL`.
- **Varne pisalne akcije (Predogled → Potrdi):** *"Ustvari nov artikel Kava mleko v NIVO3 10"*, *"Dvigni cene v tem ceniku za 5 % (faktor 1.05)"*, *"Kopiraj ta cenik na STRM 20"*, *"Dodaj sestavino 200 (0.25) v to recepturo"*.
