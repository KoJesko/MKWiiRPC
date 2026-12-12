#!/usr/bin/env python3
"""Reports which costume models Retro Rewind loads, one JSON line per load.

Retro Rewind keeps costumes as files named by costume number, and loads a racer's model
from disk when a race starts: Character/la_bike-rs-7.szs is Rosalina's 7th costume on the
Flame Runner. The base look comes from the disc, so it loads nothing here. Watching which
of those files the game opens (inotify IN_OPEN) tells the costume without reading game
memory, where Retro Rewind keeps it in no fixed place.

Read-only and needs no root: inotify only needs read access to the folder.

usage: watchCostumes.py RETRO_REWIND_ROOT
prints: {"model": "la_bike", "code": "rs", "variant": 7, "t": 1797110725.1}
"""
import ctypes, json, os, re, signal, struct, sys, time

IN_OPEN = 0x20
MODEL = re.compile(r"^([sml](?:df|[a-e])_(?:kart|bike))-([a-z]+)-(\d+)\.szs$")


def main():
    folder = os.path.join(sys.argv[1], "Character")
    libc = ctypes.CDLL("libc.so.6", use_errno=True)
    # end with the program that started us: the read below blocks, so a closed pipe
    # alone would not be noticed until the game opened a file
    libc.prctl(1, signal.SIGTERM)  # PR_SET_PDEATHSIG
    if os.getppid() == 1:
        return
    fd = libc.inotify_init()
    if fd < 0 or libc.inotify_add_watch(fd, folder.encode(), IN_OPEN) < 0:
        sys.exit(f"cannot watch {folder}: {os.strerror(ctypes.get_errno())}")
    while True:
        buf, i = os.read(fd, 65536), 0
        while i < len(buf):
            _, _, _, length = struct.unpack_from("iIII", buf, i)
            name = buf[i + 16:i + 16 + length].rstrip(b"\0").decode(errors="replace")
            i += 16 + length
            m = MODEL.match(name)
            if m:
                print(json.dumps({"model": m[1], "code": m[2], "variant": int(m[3]), "t": time.time()}), flush=True)


if __name__ == "__main__":
    main()
