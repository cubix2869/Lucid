p='src/renderer/capture/main.ts';s=open(p).read()
def r(a,b,n=1):
    global s
    assert s.count(a)>=1,a; s=s.replace(a,b)
r("      if (due || (inferenceOn && isDim())) takeIn(frame, now);\n      if (due) analyze(frame, now);\n      if (previewOn && previewPort && previewDue(now)) sendPreview(frame);\n",
"""      const wanted = due || (inferenceOn && isDim());
      const preview = previewOn && previewPort !== null && previewDue(now);
      if (!wanted && !preview) continue;
      const picture = await createImageBitmap(frame, { resizeWidth: 640, resizeHeight: Math.round((640 * frame.displayHeight) / frame.displayWidth) });
      try {
        if (wanted) takeIn(picture, now);
        if (due) analyze(picture, now);
        if (preview) sendPreview(picture);
      } finally {
        picture.close();
      }
""")
r("frame: VideoFrame","frame: ImageBitmap");r("frame.displayHeight) / frame.displayWidth","frame.height) / frame.width");r("{ displayWidth: w, displayHeight: h }","{ width: w, height: h }")
open(p,'w').write(s)
