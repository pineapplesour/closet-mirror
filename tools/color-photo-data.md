# Reading a garment's colour from an ordinary photo - measured data (8 December 2026)

Sample-closet photos are cut out onto white. Real users photograph clothes on a hanger, against a door, on a
wardrobe. This set checks the colour reading (`dominantColor` in `src/lib/color.js`, run on a 64 px copy like
the app does) on 29 Wikimedia Commons photos that keep their background: the original, uncut photos of the 20
sample garments (studio greys, black backdrops, dress forms) and 9 everyday photos (T-shirts on hangers in
front of wardrobes and doors, a store rail, a sweater on carpet, a robe on a door). We looked at each photo and wrote down the
colour names they would accept for each garment (`tools/photo-colour-set.json`). Two Commons results that show
no single garment (a full clothes rail, an empty hanger) were left out.

| Version | First reading right | Right colour among the one-tap choices |
| --- | ---: | ---: |
| Until 8 December: background = median border colour, biggest cluster | 23/29 | 23/29 (no choices shown) |
| Now: background = every colour covering 8 % of the border, centre-weighted cluster, choices offered | 24/29 | 26/29 |

What changed and why:
- **Background with several colours.** A door with a wall, a studio grey that fades to dark, a dress form:
  the border is grouped into up to four colours and each one covering at least 8 % of the border is masked
  (lightness counts half, so a gradient of the same grey is one colour). This fixed the cobalt skirt and the
  light blue shirt on graduated studio grey (both read as the backdrop before).
- **"Raspberry" added to the colour names.** The pink sweater was named "burgundy" because nothing closer
  existed.
- **One-tap choices.** When adding a piece the sheet now shows the other big colours of the photo
  ("Or one of these from the photo"), so a wrong first reading is one tap to fix, not a trip through the
  full palette. Picking one also updates the colour the try-on colour check compares against.

What still fails (3/29 have no right choice): the cream blouse on a white door with a black hanger (reads
black/brown), a black T-shirt in front of a bright wooden wardrobe, and the dark green turtleneck, which is
read correctly as a very dark green swatch but named "charcoal". The full palette ("Not right?") remains for
these. The background masking threshold (8 %, lightness half) was chosen while looking at this same set;
it is a small set, so treat the numbers as a sanity check, not a benchmark.

```
python3 tools/photo_colour_px.py /tmp/photo-set | node tools/photo-colour-eval.mjs
```

| # | Photo | Acceptable names | First reading | Also offered | First right? | Right one offered? |
| --- | --- | --- | --- | --- | --- | --- |
| 00 | [1980s blue denim jacket, Finland – 01.jpg](https://commons.wikimedia.org/wiki/File:1980s_blue_denim_jacket,_Finland_%E2%80%93_01.jpg) | light denim, grey, light grey, sky blue | black #0d0d0d | grey | **no** | yes |
| 01 | [Blauwe denim rok, objectnr 72691.JPG](https://commons.wikimedia.org/wiki/File:Blauwe_denim_rok,_objectnr_72691.JPG) | denim, navy | charcoal #243746 | denim, camel | **no** | yes |
| 02 | [Chore Jacket (51080345946).jpg](https://commons.wikimedia.org/wiki/File:Chore_Jacket_(51080345946).jpg) | charcoal, brown, khaki, grey | charcoal #584b43 | - | yes | yes |
| 03 | [Clean-blank-shirt-hanger.jpg](https://commons.wikimedia.org/wiki/File:Clean-blank-shirt-hanger.jpg) | black, charcoal | black #202020 | charcoal | yes | yes |
| 04 | [Colbert, donkerbruine Manchester jas met twee st](https://commons.wikimedia.org/wiki/File:Colbert,_donkerbruine_Manchester_jas_met_twee_steekzakken,_objectnr_25540(1).JPG) | black, brown | black #0d0a09 | beige | yes | yes |
| 05 | [Coltrui van donkergroene wol gebreid in patentst](https://commons.wikimedia.org/wiki/File:Coltrui_van_donkergroene_wol_gebreid_in_patentsteek,_van_Dolf_Henkes,_objectnr_66534.JPG) | forest green, teal | charcoal #1c342b | black, beige | **no** | **no** |
| 06 | [Crew neck T-shirt.jpg](https://commons.wikimedia.org/wiki/File:Crew_neck_T-shirt.jpg) | white, light grey | light grey #c6cbc8 | - | yes | yes |
| 07 | [Donkerblauwe spijkerbroek met oranje sierstiksel](https://commons.wikimedia.org/wiki/File:Donkerblauwe_spijkerbroek_met_oranje_sierstiksel,_Frou_Frou,_objectnr_73057.JPG) | denim, navy | denim #3e536b | navy | yes | yes |
| 08 | [Grijsgroen lamswollen truitje met korte mouwen e](https://commons.wikimedia.org/wiki/File:Grijsgroen_lamswollen_truitje_met_korte_mouwen_en_ronde_hals,_van_twinset,_objectnr_24230-1.JPG) | sage, olive, khaki | olive #63604a | grey, charcoal | yes | yes |
| 09 | [Grijze japon, objectnr 69022.JPG](https://commons.wikimedia.org/wiki/File:Grijze_japon,_objectnr_69022.JPG) | grey, charcoal | charcoal #474546 | charcoal, black | yes | yes |
| 10 | [Jersei-coll-alt.jpg](https://commons.wikimedia.org/wiki/File:Jersei-coll-alt.jpg) | grey, khaki, beige | grey #7c7362 | grey | yes | yes |
| 11 | [Knielange kobaltblauwe rok, Rotterdamsche Huisho](https://commons.wikimedia.org/wiki/File:Knielange_kobaltblauwe_rok,_Rotterdamsche_Huishoudschool,_objectnr_81595-A.JPG) | cobalt | cobalt #112e83 | light grey, navy | yes | yes |
| 12 | [Knielange wijduitlopende jurk van donkerblauw ka](https://commons.wikimedia.org/wiki/File:Knielange_wijduitlopende_jurk_van_donkerblauw_katoen,_objectnr_67257.JPG) | navy | navy #17294b | black | yes | yes |
| 13 | [Kobaltblauwe blouse met korte mouw, objectnr 815](https://commons.wikimedia.org/wiki/File:Kobaltblauwe_blouse_met_korte_mouw,_objectnr_81595-C.JPG) | cobalt | cobalt #183c89 | navy | yes | yes |
| 14 | [Lichtblauw overhemd uniform “RET”, objectnr 6462](https://commons.wikimedia.org/wiki/File:Lichtblauw_overhemd_uniform_%E2%80%9CRET%E2%80%9D,_objectnr_64629-5.JPG) | sky blue, light denim, light grey | light grey #b8c0cc | grey | yes | yes |
| 15 | [Paarse jurk, objectnr 27756.JPG](https://commons.wikimedia.org/wiki/File:Paarse_jurk,_objectnr_27756.JPG) | navy, purple, denim | navy #373a65 | black | yes | yes |
| 16 | [Rechte pantalon van donkerblauwe keper van heren](https://commons.wikimedia.org/wiki/File:Rechte_pantalon_van_donkerblauwe_keper_van_herenuniform_Leger_des_Heils,_objectnr_65680-2.JPG) | navy, black | black #111115 | black | yes | yes |
| 17 | [Trenchcoat worn by President Gerald R. Ford.jpg](https://commons.wikimedia.org/wiki/File:Trenchcoat_worn_by_President_Gerald_R._Ford.jpg) | khaki, beige, camel | khaki #9c8a6b | beige, brown | yes | yes |
| 18 | [Witte viscose cotelé blouse, “Nobela Schröder”, ](https://commons.wikimedia.org/wiki/File:Witte_viscose_cotel%C3%A9_blouse,_%E2%80%9CNobela_Schr%C3%B6der%E2%80%9D,_objectnr_20053.JPG) | white, cream, light grey | light grey #bbbfbb | light grey | yes | yes |
| 19 | [Zwart laken pantalon met klepsluiting, objectnr ](https://commons.wikimedia.org/wiki/File:Zwart_laken_pantalon_met_klepsluiting,_objectnr_80572(1).JPG) | black | black #0e0e0e | - | yes | yes |
| 21 | [Grey T-shirt with Holes 1 2017-02-22.jpg](https://commons.wikimedia.org/wiki/File:Grey_T-shirt_with_Holes_1_2017-02-22.jpg) | grey | grey #807a73 | grey | yes | yes |
| 22 | [Grey Tshirt.jpg](https://commons.wikimedia.org/wiki/File:Grey_Tshirt.jpg) | grey, light grey | light grey #afafb5 | grey | yes | yes |
| 24 | [Ironed black T-shirt (001).JPG](https://commons.wikimedia.org/wiki/File:Ironed_black_T-shirt_(001).JPG) | black, charcoal | charcoal #655a5b | charcoal, mustard | yes | yes |
| 25 | [Ironed black T-shirt (002).JPG](https://commons.wikimedia.org/wiki/File:Ironed_black_T-shirt_(002).JPG) | black, charcoal | mustard #cf852b | grey, brown | **no** | **no** |
| 26 | [Ironed black T-shirt (003).JPG](https://commons.wikimedia.org/wiki/File:Ironed_black_T-shirt_(003).JPG) | black, charcoal | charcoal #3d3938 | black | yes | yes |
| 27 | [Jacket, flying (AM 1979.118-1).jpg](https://commons.wikimedia.org/wiki/File:Jacket,_flying_(AM_1979.118-1).jpg) | brown, camel | brown #916f5a | brown | yes | yes |
| 28 | [Samue 001.jpg](https://commons.wikimedia.org/wiki/File:Samue_001.jpg) | cobalt, denim, lavender, sky blue | denim #415596 | grey, camel | yes | yes |
| 29 | [Sweater w SS.jpg](https://commons.wikimedia.org/wiki/File:Sweater_w_SS.jpg) | pink, red, raspberry | raspberry #c03f60 | khaki | yes | yes |
| 30 | [Womens orvis shirt white.jpg](https://commons.wikimedia.org/wiki/File:Womens_orvis_shirt_white.jpg) | cream, white, beige, light grey | black #150d09 | charcoal, brown | **no** | **no** |

First reading right: 24/29. Right colour among the one-tap choices: 26/29.
