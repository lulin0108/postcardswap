from ctypes import CDLL, c_char_p, c_int, c_uint, c_ulong, c_void_p
from ctypes.util import find_library
import json
import sys

z = CDLL(find_library('zbar') or 'libzbar.so.0')

def fn(name, restype, *args):
    f = getattr(z, 'zbar_' + name)
    f.restype, f.argtypes = restype, args
    return f

new_scanner = fn('image_scanner_create',c_void_p)
new_img = fn('image_create',c_void_p)
use_size = fn('image_set_size',None,c_void_p,c_uint,c_uint)
use_format = fn('image_set_format',None,c_void_p,c_ulong)
use_data = fn('image_set_data',None,c_void_p,c_char_p,c_ulong,c_void_p)
detect = fn('scan_image',c_int,c_void_p,c_void_p)
first = fn('image_first_symbol',c_void_p,c_void_p)
advance = fn('symbol_next',c_void_p,c_void_p)
kind = fn('symbol_get_type',c_int,c_void_p)
content = fn('symbol_get_data',c_char_p,c_void_p)
close_scanner = fn('image_scanner_destroy',None,c_void_p)
close_img = fn('image_destroy',None,c_void_p)

def scan(w,h,pixels):
    scanner, img = new_scanner(), new_img()
    try:
        use_format(img, int.from_bytes(b'Y800','little'))
        use_size(img, w, h)
        use_data(img, pixels, len(pixels), None)
        if detect(scanner, img)<0: raise RuntimeError('Scan failed')
        item, results = first(img), []
        while item:
            if kind(item)==64: results.append(content(item).decode('utf-8'))
            item=advance(item)
        return results
    finally:
        close_img(img)
        close_scanner(scanner)

if __name__ == '__main__':
    width = int(sys.argv[1])
    pixels = sys.stdin.buffer.read()
    assert pixels and len(pixels) % width == 0
    for threshold in (None, 133, 165, 95):
        data = pixels if threshold is None else pixels.translate(
            bytes(255 if n > threshold else 0 for n in range(256)))
        codes = scan(width, len(pixels) // width, data)
        if codes:
            break
    print(json.dumps(codes))
