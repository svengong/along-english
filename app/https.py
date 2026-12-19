"""Local classroom TLS. Only the public DER root is served to browsers."""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import fcntl
from ipaddress import IPv4Address
import os
from pathlib import Path
import secrets
import ssl
import tempfile

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

PUBLIC = 'Along-Root.cer'
PRIVATE = 'authority.pem'


@dataclass(frozen=True)
class ClassroomTLS:
    context: ssl.SSLContext
    root: bytes
    fingerprint: str
    name: str
    hosts: tuple[str, ...]
    port: int

    def url(self, host):
        return f'https://{host}:{self.port}/' if host in self.hosts else ''


def _key_bytes(key):
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                             serialization.NoEncryption())


def _write(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    os.replace(tmp.name, path)


def _builder(name, key, now, expiry, ca):
    return (x509.CertificateBuilder()
            .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)]))
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(minutes=10)).not_valid_after(expiry)
            .add_extension(x509.BasicConstraints(ca=ca, path_length=0 if ca else None), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=not ca, content_commitment=False,
                                        key_encipherment=False, data_encipherment=False,
                                        key_agreement=False, key_cert_sign=ca, crl_sign=ca,
                                        encipher_only=False, decipher_only=False), critical=True)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False))


def _authority(directory, now):
    path, public = directory / PRIVATE, directory / PUBLIC
    if path.exists():
        if path.is_symlink() or path.stat().st_mode & 0o077:
            raise RuntimeError('请将本机 authority.pem 权限设为 600，并使用普通文件。')
        data = path.read_bytes()
        key = serialization.load_pem_private_key(data, password=None)
        root = x509.load_pem_x509_certificate(data)
        root.verify_directly_issued_by(root)
        if root.public_key() != key.public_key():
            raise RuntimeError('本机根证书和密钥不匹配，请恢复原始证书目录。')
    else:
        if public.exists():
            raise RuntimeError('本机 CA 私钥缺失，请恢复原证书目录，不能凭公开证书重新签发。')
        key = ec.generate_private_key(ec.SECP256R1())
        name = 'Along Local CA ' + secrets.token_hex(4).upper()
        issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
        root = (_builder(name, key, now, now + timedelta(days=3650), True)
                .issuer_name(issuer).sign(key, hashes.SHA256()))
        _write(path, _key_bytes(key) + root.public_bytes(serialization.Encoding.PEM))
    if not root.not_valid_before_utc <= now < root.not_valid_after_utc - timedelta(days=1):
        raise RuntimeError('请检查系统时间或本机 CA 有效期。')
    der = root.public_bytes(serialization.Encoding.DER)
    if public.exists() and public.read_bytes() != der:
        raise RuntimeError('公开证书与本机 CA 不匹配，请检查证书目录。')
    if not public.exists():
        _write(public, der)
    return key, root, der


def provision(directory: Path, addresses, port: int):
    """Issue a fresh, non-CA server certificate for this Mac's local addresses at startup."""
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    if directory.is_symlink() or directory.stat().st_mode & 0o077:
        raise RuntimeError('请使用仅当前用户可访问的 HTTPS 目录，权限为 700。')
    hosts = tuple(dict.fromkeys(['127.0.0.1', *addresses]))
    names = [x509.IPAddress(IPv4Address(host)) for host in hosts] + [x509.DNSName('localhost')]
    now = datetime.now(timezone.utc)
    with (directory / '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        ca, root, der = _authority(directory, now)
    key = ec.generate_private_key(ec.SECP256R1())
    expiry = min(root.not_valid_after_utc, now + timedelta(days=365))
    cert = (_builder('Along Classroom', key, now, expiry, False)
            .issuer_name(root.subject)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca.public_key()), critical=False)
            .add_extension(x509.SubjectAlternativeName(names), critical=False)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .sign(ca, hashes.SHA256()))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    with tempfile.NamedTemporaryFile(dir=directory) as leaf:
        leaf.write(cert.public_bytes(serialization.Encoding.PEM) + _key_bytes(key))
        leaf.flush()
        ctx.load_cert_chain(leaf.name)
    return ClassroomTLS(ctx, der, root.fingerprint(hashes.SHA256()).hex(':').upper(),
                        root.subject.get_attributes_for_oid(NameOID.COMMON_NAME)[0].value,
                        hosts, port)
