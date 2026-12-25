"""Recorte latino da Carlito para a pré-visualização do currículo na tela: 160 KB em vez de 1,1 MB (o PDF usa a fonte inteira).

A licença (OFL.txt) só permite distribuir uma versão modificada com outro nome: por isso "Farol Curriculo".
Uso, a partir da raiz do projeto: pip install fonttools brotli && python assets/fonts/curriculo-web/gerar.py
"""

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

NAME = "Farol Curriculo"
# A mesma lista está em src/components/resumes/resume-document.tsx (unicode-range).
UNICODES = "U+20-7E,U+A0-17F,U+218-21B,U+2010-2015,U+2018-201E,U+2020-2022,U+2026,U+202F,U+2039-203A,U+20AC,U+2122,U+2190-2193,U+2212"
STYLES = {"Regular": "Regular", "Bold": "Bold", "Italic": "Italic", "BoldItalic": "Bold Italic"}

here = Path(__file__).parent
for file, style in STYLES.items():
    font = TTFont(here.parent / "carlito" / f"Carlito-{file}.ttf")
    options = subset.Options(layout_features=[*subset.Options._layout_features_default, "tnum"], name_IDs=["*"], notdef_outline=True)
    cut = subset.Subsetter(options)
    cut.populate(unicodes=subset.parse_unicodes(UNICODES))
    cut.subset(font)
    # Ficam os avisos de direitos autorais e de licença; saem os nomes reservados.
    names = {1: NAME, 2: style, 3: f"{NAME} {style}", 4: f"{NAME} {style}", 6: f"{NAME.replace(' ', '')}-{file}"}
    for record in list(font["name"].names):
        if record.nameID in names:
            record.string = names[record.nameID]
        elif record.nameID not in (0, 13, 14):
            font["name"].names.remove(record)
    font.flavor = "woff2"
    font.save(here / f"{file}.woff2")
