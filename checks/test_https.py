"""Trust a disposable Along CA only inside the test's SSL context."""
import hashlib
import ssl
import tempfile
import unittest
from pathlib import Path
from aiohttp import ClientSession, ClientConnectorCertificateError
from aiohttp.test_utils import TestServer
from app import server
from app.https import PRIVATE, PUBLIC, provision


class ClassroomHTTPS(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / 'https'
        self.tls = provision(self.path, ['192.168.1.3'], 17682)

    def test_reissue(self):
        old = self.tls
        new = provision(self.path, ['192.168.1.4'], 17682)
        self.assertEqual(old.root, new.root)
        self.assertEqual((self.path / PUBLIC).read_bytes(), old.root)
        self.assertEqual((self.path / PRIVATE).stat().st_mode & 0o777, 0o600)
        self.assertEqual(new.url('192.168.1.3'), '')
        self.assertEqual(new.url('192.168.1.4'), 'https://192.168.1.4:17682/')
        self.assertEqual(new.url('example.com'), '')
        self.assertNotEqual(provision(self.path.parent/'other', [], 17682).root, old.root)

    def test_do_not_replace_missing_key(self):
        (self.path / PRIVATE).rename(self.path / 'lost')
        with self.assertRaises(RuntimeError):
            provision(self.path, [], 17682)

    async def test_tls_chain_and_download(self):
        tls = self.tls
        app = server.application(tls)
        app.cleanup_ctx.clear()
        trusted = ssl.create_default_context(cadata=tls.root)
        trusted.verify_flags |= ssl.VERIFY_X509_STRICT
        site = TestServer(app)
        await site.start_server(ssl=tls.context)
        self.addAsyncCleanup(site.close)
        async with ClientSession() as client:
            with self.assertRaises(ClientConnectorCertificateError):
                await client.get(site.make_url('/'), ssl=ssl.create_default_context())
            async def get(path):
                return await client.get(site.make_url(path), ssl=trusted)
            status = await (await get('/api/status')).json()
            self.assertEqual(status['https']['url'], 'https://192.168.1.3:17682/')
            cert = await get('/'+PUBLIC)
            self.assertEqual(cert.content_type,'application/x-x509-ca-cert')
            self.assertEqual(hashlib.sha256(await cert.read()).hexdigest().upper(),
                             status['https']['fingerprint'].replace(':',''))
            for path in ['/phone.svg','/root.svg']:
                self.assertIn(b'<svg',await (await get(path)).read())
            for path in ['/'+PRIVATE, '/.along/https/'+PRIVATE, '/app/https.py']:
                self.assertEqual((await get(path)).status,404)
