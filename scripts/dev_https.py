#!/usr/bin/env python3
"""
Local development server for LocalSkyMap PWA.

Usage:
  python3 scripts/dev_https.py              # HTTP on http://localhost:8080
  python3 scripts/dev_https.py --https      # Self-signed HTTPS on https://<LAN-IP>:8443 for iPhone testing
"""

import argparse
import http.server
import os
import socket
import ssl
import subprocess
import tempfile

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def get_lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def ensure_self_signed_cert(cert_dir, lan_ip):
    cert_path = os.path.join(cert_dir, "localskymap-dev.pem")
    key_path = os.path.join(cert_dir, "localskymap-dev-key.pem")
    if not (os.path.exists(cert_path) and os.path.exists(key_path)):
        cmd = [
            "openssl", "req", "-x509", "-newkey", "rsa:2048",
            "-keyout", key_path, "-out", cert_path,
            "-days", "30", "-nodes",
            "-subj", f"/CN={lan_ip}",
            "-addext", f"subjectAltName=DNS:localhost,IP:127.0.0.1,IP:{lan_ip}",
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return cert_path, key_path


def main():
    parser = argparse.ArgumentParser(description="Run LocalSkyMap local server")
    parser.add_argument("--https", action="store_true", help="Enable self-signed HTTPS for iPhone sensors")
    parser.add_argument("--port", type=int, default=0, help="Port number")
    args = parser.parse_args()

    os.chdir(BASE_DIR)
    port = args.port or (8443 if args.https else 8080)
    lan_ip = get_lan_ip()

    handler = http.server.SimpleHTTPRequestHandler
    httpd = http.server.ThreadingHTTPServer(("0.0.0.0", port), handler)

    if args.https:
        cert_dir = tempfile.gettempdir()
        cert_path, key_path = ensure_self_signed_cert(cert_dir, lan_ip)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=cert_path, keyfile=key_path)
        httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
        print(f"LocalSkyMap HTTPS Server running:")
        print(f"  Mac   : https://localhost:{port}/")
        print(f"  iPhone: https://{lan_ip}:{port}/  (Accept self-signed cert warning on first visit)")
    else:
        print(f"LocalSkyMap HTTP Server running at http://localhost:{port}/")

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
