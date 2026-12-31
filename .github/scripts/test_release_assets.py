import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import release_assets as assets


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.folder = Path(root.name)
        sums = []
        for name in sorted(assets.archives("1.2.3")):
            path = self.folder / name
            path.write_bytes(b"test")
            sums.append(f"{assets.digest(path)}  {name}\n")
            (self.folder / (name + ".sha256")).write_text(sums[-1])
        (self.folder / "checksums.txt").write_text("".join(sums))
        self.files = assets.validate(self.folder, "1.2.3")

    def test_reject_extra_missing_and_changed(self):
        extra = self.folder / "unexpected"
        extra.write_text("extra")
        with self.assertRaises(SystemExit):
            assets.validate(self.folder, "1.2.3")
        extra.unlink()
        path = self.folder / next(iter(assets.archives("1.2.3")))
        path.write_bytes(b"changed")
        with self.assertRaises(SystemExit):
            assets.validate(self.folder, "1.2.3")
        path.unlink()
        with self.assertRaises(SystemExit):
            assets.validate(self.folder, "1.2.3")

    @patch("release_assets.existing")
    @patch("release_assets.subprocess.run")
    def test_resume_and_verify(self, run, existing):
        remote = {path.name: path.read_bytes() for path in self.files[:-1]}
        def view(*args):
            return {"assets": [{"name": name} for name in remote]}
        def command(argv, **kwargs):
            if argv[2] == "download":
                for name, data in remote.items():
                    (Path(argv[-1]) / name).write_bytes(data)
            else:
                self.assertEqual(argv[2], "upload")
                self.assertEqual(argv[6:], [self.files[-1]])
                remote[self.files[-1].name] = self.files[-1].read_bytes()
        existing.side_effect = view
        run.side_effect = command
        assets.publish(self.files, "owner/repo", "v1.2.3", [])
        self.assertEqual(run.call_count, 3)
        assets.publish(self.files, "owner/repo", "v1.2.3", [])
        self.assertEqual(run.call_count, 4)
        remote[self.files[0].name] = b"conflict"
        with self.assertRaisesRegex(SystemExit, "Refusing"):
            assets.publish(self.files, "owner/repo", "v1.2.3", [])
        self.assertEqual(run.call_count, 5)

    def test_require_all_six_unique_archive_digests(self):
        self.assertEqual(len(self.files), 13)
        manifest = self.folder / "checksums.txt"
        lines = manifest.read_text().splitlines(keepends=True)
        self.assertEqual(len(lines), 6)
        manifest.write_text("".join(lines[:-1] + [lines[0]]))
        with self.assertRaisesRegex(SystemExit, "checksums.txt"):
            assets.validate(self.folder, "1.2.3")

    def test_reject_symlink_even_when_contents_match(self):
        path = self.folder / "tinysync_1.2.3_linux_amd64.tar.gz"
        path.unlink()
        path.symlink_to("tinysync_1.2.3_linux_arm64.tar.gz")
        with self.assertRaisesRegex(SystemExit, "Invalid release file"):
            assets.validate(self.folder, "1.2.3")

    @patch("release_assets.subprocess.run")
    def test_failed_query_does_not_create_release(self, run):
        run.return_value.returncode = 1
        run.return_value.stderr = "HTTP 403"
        with self.assertRaisesRegex(SystemExit, "Cannot read"):
            assets.publish(self.files, "owner/repo", "v1.2.3", [])
        run.assert_called_once()
