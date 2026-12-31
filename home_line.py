#!/usr/bin/env python3
"""Lets the Skull Knight's browser use the home internet connection instead of the VPN.

    python3 home_line.py      shows which connection job sites see, with and without this

Why: the Fedora PC sends everything through Proton VPN, so employers saw a data center. Greenhouse lists
exactly that as a high-risk sign of a fake applicant
(https://support.greenhouse.io/hc/en-us/articles/42738009117467-Fraud-detection). Drew is a real person at home
in Georgia, so his applications should come from there (Drew, 2026-12-24). It hides nothing: it shows more of
the truth than the VPN did. Only this one browser is affected. Torrents and everything else stay on the VPN.

How it works:
    1. find the real network card (Wi-Fi or cable), whatever its name is today
    2. listen on this computer only, at a random port, as a "proxy": a helper the browser sends its traffic through
    3. for each page, open the connection on that card, so Linux skips the VPN's route
    4. stop when the application is finished
Needs no administrator rights and changes no network setting. Linux only. Standard library only.
"""
import contextlib
import ipaddress
import json
import select
import socket
import socketserver
import subprocess
import threading
import urllib.request
from pathlib import Path

BIND_TO_CARD = getattr(socket, "SO_BINDTODEVICE", 25)        # 25 is Linux's number for it


def card():
    """The name of the real network card that leads to the internet. OSError when there is none.

    A VPN also counts as a network card to Linux, but only real hardware has a `device` entry in /sys.
    """
    routes = subprocess.run(["ip", "-4", "-o", "route", "show", "default"], capture_output=True, text=True).stdout
    for line in routes.splitlines():
        words = line.split()
        name = words[words.index("dev") + 1] if "dev" in words else ""
        if name and Path(f"/sys/class/net/{name}/device").exists():
            return name
    raise OSError("no home connection found")


def dial(host, port, name, wait=20):
    """Open one connection to a website through the given network card.

    Only public addresses are allowed, so a web page can't use this to reach other devices at home.
    IPv4 only: the home line and the VPN handle IPv6 differently, and one address is enough.
    """
    problem = OSError(f"no public address for {host}")
    for *_, where in socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM):
        if not ipaddress.ip_address(where[0]).is_global:
            continue
        line = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            line.settimeout(wait)
            line.setsockopt(socket.SOL_SOCKET, BIND_TO_CARD, name.encode() + b"\0")
            line.connect(where)
            line.settimeout(None)
            return line
        except OSError as err:
            line.close()
            problem = err
    raise problem


def carry(a, b, idle=300):
    """Pass bytes both ways until either side hangs up or nothing moves for five minutes."""
    while True:
        ready, _, _ = select.select([a, b], [], [], idle)
        if not ready:
            return
        for one in ready:
            data = one.recv(65536)
            if not data:
                return
            (b if one is a else a).sendall(data)


class Call(socketserver.StreamRequestHandler):
    """One request from the browser. HTTPS stays sealed: this passes it on and can't read it."""

    def handle(self):
        """Read where the browser wants to go, connect there, and pass everything along."""
        first = self.rfile.readline(65536).decode("latin-1").split()
        headers = []
        while (line := self.rfile.readline(65536)) not in (b"\r\n", b"\n", b""):
            headers.append(line)
        try:
            verb, target = first[:2]
            sealed = verb == "CONNECT"
            place = target if sealed else target.split("://", 1)[1].split("/", 1)[0]
            host, _, port = place.partition(":")
            port = int(port or 80)
            if port not in (80, 443):
                raise OSError("only web pages")
            far = dial(host, port, self.server.card)
        except (OSError, ValueError, IndexError):
            self.wfile.write(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            return
        with far, contextlib.suppress(OSError):
            if sealed:
                self.wfile.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
            else:
                # Plain http: ask for the page itself, one page per connection, so a second site can't slip onto this one.
                path = "/" + (target.split("://", 1)[1].split("/", 1) + [""])[1]
                keep = [h for h in headers if not h.lower().startswith((b"proxy-", b"connection:"))]
                far.sendall(f"{verb} {path} HTTP/1.1\r\n".encode("latin-1") + b"".join(keep) + b"Connection: close\r\n\r\n")
            # Anything the browser sent early (a form's contents) is already in the read buffer, so send that first.
            self.connection.setblocking(False)
            early = self.rfile.peek() or b""
            self.connection.setblocking(True)
            if early:
                far.sendall(self.rfile.read(len(early)))
            carry(self.connection, far)


class Desk(socketserver.ThreadingTCPServer):
    """Takes many requests at once, from this computer only."""
    daemon_threads = True
    allow_reuse_address = True


@contextlib.contextmanager
def home_line():
    """Run the helper while the browser is open. Gives the address to hand the browser. OSError if there is no home connection."""
    name = card()
    dial("example.com", 443, name).close()                   # prove it works before an application depends on it
    with Desk(("127.0.0.1", 0), Call) as desk:
        desk.card = name
        threading.Thread(target=desk.serve_forever, daemon=True).start()
        try:
            yield f"http://127.0.0.1:{desk.server_address[1]}"
        finally:
            desk.shutdown()


def seen_as(proxy=None):
    """The internet company and town a website sees."""
    way = urllib.request.build_opener(urllib.request.ProxyHandler({"https": proxy, "http": proxy} if proxy else {}))
    got = json.load(way.open("https://ipinfo.io/json", timeout=20))
    return f"{got.get('org')}, {got.get('city')}, {got.get('region')}"


if __name__ == "__main__":
    print("Everything else:", seen_as())
    with home_line() as here:
        print("His browser:    ", seen_as(here))
