from PIL import Image, ImageFilter, ImageDraw
import numpy as np, os, sys
# Adam's icon from the drawing as it was given (source.png: white line art on black).
#   python3 make-icon.py            writes adam-mark.png, adam-mark-dark-ink.png, adam-app.png here
# and the sizes the build uses into ../../packaging/icons (adam-<size>.png and adam.ico).
HERE=os.path.dirname(os.path.abspath(__file__))
I=sys.argv[1] if len(sys.argv)>1 else os.path.join(HERE,'source.png')
src=Image.open(I).convert('L')
big=src.resize((src.width*4, src.height*4), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
l=np.asarray(big).astype(np.float32)
lo,hi=34,170
a=np.clip((l-lo)/(hi-lo),0,1)**0.9
# Background grain goes: only ink near real ink stays, behind a soft-edged mask (no blocky cut).
near=Image.fromarray(((a>0.3)*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(41)).filter(ImageFilter.GaussianBlur(14))
a*=np.clip(np.asarray(near).astype(np.float32)/255*1.6,0,1)
alpha=Image.fromarray((a*255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(radius=3, percent=60, threshold=0))
alpha=alpha.crop(alpha.point(lambda v: 255 if v>24 else 0).getbbox())
def square(size, pad):
    inner=round(size*(1-2*pad)); s=inner/max(alpha.size)
    m=alpha.resize((max(1,round(alpha.width*s)), max(1,round(alpha.height*s))), Image.LANCZOS)
    out=Image.new('L',(size,size),0); out.paste(m,((size-m.width)//2,(size-m.height)//2)); return out
M=square(2048,0.02)   # the master, in which the places below are given (twice the 1024 mark's)
m=np.asarray(M).astype(np.float32)/255
# The glass below its waist is grey hatching with a cut-off edge, run into the outline. Its upper
# half is clean and the glass is symmetric: the lower half is the upper one mirrored at the waist.
yy,xx=np.mgrid[0:2048,0:2048]
WAIST,X0,X1,H=1516,214,1800,292          # the mirror line, the glass between the end caps, how far
upper=m[WAIST-H:WAIST, :]
mirrored=m.copy(); mirrored[WAIST:WAIST+H, :]=upper[::-1, :]
inside=((xx>X0)&(xx<X1)&(yy>=WAIST-2)&(yy<WAIST+H)).astype(np.float32)
inside=np.asarray(Image.fromarray((inside*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)/255
clean=m*(1-inside)+mirrored*inside
# What is left of the sand's top edge along the waist, either side of where the glass crosses.
streak=((((xx<830)|(xx>1280))&(np.abs(yy-WAIST)<26))|(((xx<760)|(xx>1350))&(np.abs(yy-WAIST)<48)))&(xx>X0+60)&(xx<X1-60)
streak=streak.astype(np.float32)
streak=np.asarray(Image.fromarray((streak*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(4))).astype(np.float32)/255
clean*=1-streak
M=Image.fromarray((np.clip(clean,0,1)*255).astype(np.uint8))
def glyph(size, pad, colour=(255,255,255)):
    inner=round(size*(1-2*pad)/0.96); g=M.resize((inner,inner),Image.LANCZOS)
    al=Image.new('L',(size,size),0); o=(size-inner)//2
    al.paste(g.crop((max(0,-o),max(0,-o),inner-max(0,-o),inner-max(0,-o))),(max(0,o),max(0,o)))
    im=Image.new('RGBA',(size,size),colour+(0,)); im.putalpha(al); return im
def tile(size):
    S=size*4; t=Image.new('RGBA',(S,S),(0,0,0,0))
    ImageDraw.Draw(t).rounded_rectangle((0,0,S-1,S-1), radius=round(S*0.225), fill=(14,14,16,255))
    t=t.resize((size,size),Image.LANCZOS); t.alpha_composite(glyph(size,0.13)); return t
master=glyph(1024,0.02); master.save(os.path.join(HERE,'adam-mark.png'))
glyph(1024,0.02,(16,16,18)).save(os.path.join(HERE,'adam-mark-dark-ink.png'))
app=tile(1024); app.save(os.path.join(HERE,'adam-app.png'))
icons=os.path.join(HERE,'..','..','packaging','icons')
for s in [16,32,64,128,256,512,1024]: app.resize((s,s),Image.LANCZOS).save(os.path.join(icons,f'adam-{s}.png'), optimize=True)
app.save(os.path.join(icons,'adam.ico'), sizes=[(s,s) for s in [16,24,32,48,64,128,256]])
