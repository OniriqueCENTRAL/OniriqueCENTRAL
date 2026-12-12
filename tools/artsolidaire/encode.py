# Encode une suite 0001.png… en MP4 H.264 avec le FFmpeg intégré à Blender (appelé par film.mjs).
#   blender -b --factory-startup -P tools/artsolidaire/encode.py -- <dossier> <sortie.mp4> <largeur> <hauteur> <kbit/s>
import os
import sys

import bpy

dossier, sortie, largeur, hauteur, debit = sys.argv[sys.argv.index("--") + 1:]
images = sorted(f for f in os.listdir(dossier) if f.endswith(".png"))
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = int(largeur), int(hauteur), 100
sc.render.fps, sc.frame_start, sc.frame_end = 24, 1, len(images)
sc.view_settings.view_transform = "Standard"  # les PNG sont déjà finis : aucune retouche de couleur
sc.view_settings.look = "None"
sed = sc.sequence_editor_create()
bande = sed.strips.new_image("film", os.path.join(dossier, images[0]), 1, 1, fit_method="FIT")
for f in images[1:]:
    bande.elements.append(f)
bande.transform.filter = "BILINEAR"
im = sc.render.image_settings
if hasattr(im, "media_type"):
    im.media_type = "VIDEO"
im.file_format = "FFMPEG"
ff = sc.render.ffmpeg
ff.format, ff.codec, ff.audio_codec = "MPEG4", "H264", "NONE"
ff.constant_rate_factor, ff.ffmpeg_preset = "NONE", "BEST"
ff.video_bitrate, ff.maxrate, ff.buffersize, ff.gopsize = int(debit), int(debit) * 2, 2000, 48
sc.render.use_sequencer = True
sc.render.filepath = sortie
bpy.ops.render.render(animation=True)
