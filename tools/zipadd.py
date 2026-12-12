#!/usr/bin/env python3
"""Ajoute un fichier à un APK (archive zip) sans le recompresser inutilement."""
import shutil
import sys
import zipfile

if len(sys.argv) != 5:
    print("usage: zipadd.py source.apk sortie.apk fichier nom_dans_archive", file=sys.stderr)
    sys.exit(2)

source, target, entry, arcname = sys.argv[1:]
shutil.copyfile(source, target)
with zipfile.ZipFile(target, "a", zipfile.ZIP_DEFLATED) as archive:
    archive.write(entry, arcname)
print(f"{arcname} ajouté à {target}")
