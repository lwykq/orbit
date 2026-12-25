"""Makes app/icon.ico, app/mac/icon.png and page/icon.png from a picture of the black hole (see shoot.mjs)."""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance

HERE = Path(__file__).resolve().parent.parent
SIZE = 1024

def main(picture):
    hole = Image.open(picture).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
    hole = ImageEnhance.Color(ImageEnhance.Brightness(hole).enhance(1.12)).enhance(1.2)
    mask = Image.new("L", (SIZE * 2, SIZE * 2), 0)
    ImageDraw.Draw(mask).rounded_rectangle((40, 40, SIZE * 2 - 40, SIZE * 2 - 40), 440, fill=255)
    icon = hole.convert("RGBA")
    icon.putalpha(mask.resize((SIZE, SIZE), Image.LANCZOS))
    icon.resize((256, 256), Image.LANCZOS).save(HERE / "page" / "icon.png")
    # A Mac wants some room around it.
    room = Image.new("RGBA", (SIZE, SIZE))
    room.alpha_composite(icon.resize((856, 856), Image.LANCZOS), (84, 84))
    room.save(HERE / "app" / "mac" / "icon.png", optimize=True)
    # At small sizes the ring needs all the room it can get.
    close = icon.copy()
    middle = hole.crop((160, 160, 864, 864)).resize((SIZE, SIZE), Image.LANCZOS).convert("RGBA")
    middle.putalpha(mask.resize((SIZE, SIZE), Image.LANCZOS))
    sizes = [(16, middle), (20, middle), (24, middle), (32, middle), (48, close), (64, close), (128, close), (256, close)]
    images = [picture.resize((n, n), Image.LANCZOS) for n, picture in sizes]
    images[-1].save(HERE / "app" / "icon.ico", format="ICO", sizes=[(n, n) for n, _ in sizes], append_images=images[:-1])

main(sys.argv[1])
