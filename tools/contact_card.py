import io
import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "web/assets"
FONT_MODULES = ROOT / "node_modules"
WIDTH, HEIGHT = 1600, 960
PAPER, INK, SECONDARY = "#ecdee1", "#302027", "#655055"
LEFT = 122


def font(size, face="normal"):
    if face == "mono":
        path = "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2"
    else:
        path = f"@fontsource-variable/instrument-sans/files/instrument-sans-latin-standard-{face}.woff2"
    return ImageFont.truetype(FONT_MODULES / path, size)


def text(draw, value, y, typeface, color=INK):
    draw.text((LEFT, y), value, font=typeface, fill=color, anchor="ls")


def wrap(value, typeface, max_width):
    line = ""
    for word in value.split():
        candidate = f"{line} {word}" if line else word
        if line and typeface.getlength(candidate) > max_width:
            yield line
            line = word
        else:
            line = candidate
    if line:
        yield line


def front_face(name, card):
    image = Image.new("RGBA", (WIDTH, HEIGHT), PAPER)
    with Image.open(ASSETS / "cerejeira@card.png") as source:
        cherry = source.convert("RGBA")
    if cherry.height != HEIGHT:
        cherry = cherry.resize((round(cherry.width * HEIGHT / cherry.height), HEIGHT), Image.Resampling.LANCZOS)
    image.alpha_composite(cherry, (WIDTH - cherry.width, 0))

    draw = ImageDraw.Draw(image)
    text(draw, name, 315, font(88))
    text(draw, card["occupation"], 378, font(40), SECONDARY)
    text(draw, card["statement"], 516, font(52, "italic"))
    description_font = font(36)
    for index, line in enumerate(wrap(card["description"], description_font, 730)):
        text(draw, line, 584 + index * 49, description_font)

    tag_font = font(28, "mono")
    x = LEFT
    for tag in card.get("tags", []):
        width = round(tag_font.getlength(tag)) + 28
        draw.rounded_rectangle((x, 704, x + width, 758), radius=7, outline="#b6959d", width=2)
        draw.text((x + 14, 731), tag, font=tag_font, fill=INK, anchor="lm")
        x += width + 20
    return image


def short_url(url):
    address = urlsplit(url)
    return address.netloc + address.path.rstrip("/")


def back_face(email, portfolio_url, github_url):
    image = Image.new("RGBA", (WIDTH, HEIGHT), PAPER)
    draw = ImageDraw.Draw(image)

    label_font = font(28, "mono")
    detail_font = font(38, "mono")
    entries = [("E-mail", email), ("Portfólio", short_url(portfolio_url))]
    if github_url:
        entries.append(("GitHub", short_url(github_url)))
    first_y = 346 if len(entries) == 2 else 278
    for index, (label, value) in enumerate(entries):
        y = first_y + index * 174
        text(draw, label, y, label_font, SECONDARY)
        text(draw, value, y + 66, detail_font)
    return image


def generate():
    profile = json.loads((ROOT / "internal/portfolio/data/profile.json").read_text(encoding="utf-8"))
    contact = profile["contact"]
    card = contact["card"]
    stem = card["fileStem"]
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", stem):
        raise ValueError("Contact card fileStem must be a lowercase filename stem")

    front = front_face(profile["identity"]["name"], card)
    back = back_face(contact["email"], card["portfolioURL"], contact.get("githubURL"))

    download = Image.new("RGBA", (WIDTH, HEIGHT * 2))
    download.paste(front, (0, 0))
    download.paste(back, (0, HEIGHT))

    mask = Image.new("L", (WIDTH, HEIGHT))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, WIDTH - 1, HEIGHT - 1), radius=36, fill=255)
    for face in (front, back):
        face.putalpha(mask)

    output = ASSETS / "contact"
    output.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=output) as temporary:
        for filename, image in ((f"{stem}-frente.png", front), (f"{stem}-verso.png", back), (f"{stem}.png", download)):
            destination = output / filename
            encoded = io.BytesIO()
            image.save(encoded, format="PNG")
            data = encoded.getvalue()
            if not destination.exists() or destination.read_bytes() != data:
                pending = Path(temporary) / filename
                pending.write_bytes(data)
                pending.replace(destination)


if __name__ == "__main__":
    generate()
