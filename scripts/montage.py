import sys
from PIL import Image
out, cols, scale, *files = sys.argv[1:]
cols=int(cols); scale=float(scale)
ims=[Image.open(f).convert('RGB') for f in files]
ims=[im.resize((int(im.width*scale), int(im.height*scale)), Image.LANCZOS) for im in ims]
w=max(i.width for i in ims); h=max(i.height for i in ims)
rows=(len(ims)+cols-1)//cols
M=Image.new('RGB',(cols*w+(cols-1)*8, rows*h+(rows-1)*8),(255,255,255))
for k,im in enumerate(ims): M.paste(im,((k%cols)*(w+8),(k//cols)*(h+8)))
M.save(out)
