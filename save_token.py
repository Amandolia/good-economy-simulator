#!/usr/bin/env python3
"""Run `claude setup-token` and save the key it prints, without showing the key.

    python3 save_token.py OUTFILE COMMAND [ARGS...]

`claude setup-token` only prints its one-year key on screen. This runs it in a wide virtual
terminal (so the key stays on one line), passes everything else through as normal, stops
showing output at the first sign of the key, and writes the key to OUTFILE, readable only
by this user. Exit code 0 means a key was saved. Standard library only.
"""
import fcntl
import os
import pty
import re
import struct
import sys
import termios

KEY = re.compile(rb"sk-ant-oat[A-Za-z0-9_-]{20,}")
ESCAPES = re.compile(rb"\x1b\[[0-9;?]*[ -/]*[@-~]")   # colour and cursor codes


def main() -> int:
    """Run the command, hide and collect the key, and save it."""
    outfile, command = sys.argv[1], sys.argv[2:]
    seen = bytearray()

    def read(fd):
        """Pass output through until the key appears; from then on show nothing."""
        if not seen:                                  # first read: widen the virtual screen
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 400, 0, 0))
        data = os.read(fd, 65536)
        seen.extend(data)
        # b"\r" and not b"": an empty result would tell pty the command has ended.
        return b"\r" if b"sk-ant-" in ESCAPES.sub(b"", bytes(seen)) and data else data

    # Start at 400 columns: the command may draw its first screen before the first read.
    pty.spawn(["/bin/sh", "-c", 'stty cols 400 rows 50; exec "$@"', "sh", *command], read)
    keys = KEY.findall(ESCAPES.sub(b"", bytes(seen)))
    if not keys:
        return 1
    fd = os.open(outfile, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(max(keys, key=len))                   # redraws can leave shorter partial copies
    return 0


if __name__ == "__main__":
    sys.exit(main())
