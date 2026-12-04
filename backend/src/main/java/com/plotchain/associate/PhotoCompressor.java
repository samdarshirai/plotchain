package com.plotchain.associate;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;

// Shrinks a profile photo to a square JPEG of at most MAX_BYTES using only the JDK's ImageIO.
// Decoded size is checked from the header BEFORE the pixels are allocated, so a small but
// huge-dimension file cannot exhaust memory.
final class PhotoCompressor {

    static final int MAX_BYTES = 250 * 1024;
    static final long MAX_PIXELS = 50_000_000L;
    private static final int[] SIDES = {512, 384, 256};
    private static final float[] QUALITIES = {0.85f, 0.75f, 0.65f, 0.55f, 0.45f, 0.40f};

    private PhotoCompressor() { }

    /** Returns JPEG bytes, or throws InvalidPhotoUploadException if the file is not a decodable image. */
    static byte[] compress(byte[] input) {
        try {
            BufferedImage source = decode(input);
            source = applyOrientation(source, exifOrientation(input));
            BufferedImage square = cropSquare(source);
            byte[] best = null;
            for (int side : SIDES) {
                BufferedImage scaled = scale(square, Math.min(side, square.getWidth()));
                for (float q : QUALITIES) {
                    best = encode(scaled, q);
                    if (best.length <= MAX_BYTES) {
                        return best;
                    }
                }
            }
            return best; // 256px at q0.40 is far below 250 KB in practice
        } catch (IOException e) {
            throw new InvalidPhotoUploadException("could not read the photo: " + e.getMessage());
        }
    }

    private static BufferedImage decode(byte[] input) throws IOException {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(input))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                throw new IOException("unsupported or corrupt image");
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                long pixels = (long) reader.getWidth(0) * reader.getHeight(0);
                if (pixels > MAX_PIXELS) {
                    throw new InvalidPhotoUploadException("photo dimensions are too large");
                }
                BufferedImage img = reader.read(0);
                if (img == null) {
                    throw new IOException("unsupported or corrupt image");
                }
                return img;
            } finally {
                reader.dispose();
            }
        }
    }

    private static BufferedImage cropSquare(BufferedImage img) {
        int side = Math.min(img.getWidth(), img.getHeight());
        int x = (img.getWidth() - side) / 2;
        int y = (img.getHeight() - side) / 2;
        return img.getSubimage(x, y, side, side);
    }

    // Flattens transparency onto white (JPEG has no alpha) and downscales; never upscales.
    private static BufferedImage scale(BufferedImage img, int side) {
        BufferedImage out = new BufferedImage(side, side, BufferedImage.TYPE_INT_RGB);
        var g = out.createGraphics();
        try {
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, side, side);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.drawImage(img.getScaledInstance(side, side, java.awt.Image.SCALE_AREA_AVERAGING), 0, 0, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    private static byte[] encode(BufferedImage img, float quality) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        try {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(quality);
            param.setProgressiveMode(ImageWriteParam.MODE_DEFAULT);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            try (MemoryCacheImageOutputStream out = new MemoryCacheImageOutputStream(bos)) {
                writer.setOutput(out);
                writer.write(null, new IIOImage(img, null, null), param);
            }
            return bos.toByteArray();
        } finally {
            writer.dispose();
        }
    }

    // --- EXIF orientation (JPEG APP1 only; anything else is treated as upright) ---

    static int exifOrientation(byte[] d) {
        if (d.length < 4 || (d[0] & 0xFF) != 0xFF || (d[1] & 0xFF) != 0xD8) {
            return 1;
        }
        int i = 2;
        while (i + 4 <= d.length && (d[i] & 0xFF) == 0xFF) {
            int marker = d[i + 1] & 0xFF;
            int len = ((d[i + 2] & 0xFF) << 8) | (d[i + 3] & 0xFF);
            if (marker == 0xE1 && len >= 16 && i + 4 + 6 <= d.length
                && d[i + 4] == 'E' && d[i + 5] == 'x' && d[i + 6] == 'i' && d[i + 7] == 'f') {
                return readTiffOrientation(d, i + 10, Math.min(d.length, i + 2 + len));
            }
            if (marker == 0xDA) {
                break;
            }
            i += 2 + len;
        }
        return 1;
    }

    private static int readTiffOrientation(byte[] d, int tiff, int end) {
        if (tiff + 8 > end) {
            return 1;
        }
        boolean le = d[tiff] == 'I';
        int ifd = tiff + (int) u32(d, tiff + 4, le);
        if (ifd < tiff || ifd + 2 > end) {
            return 1;
        }
        int n = (int) u16(d, ifd, le);
        for (int e = 0; e < n; e++) {
            int p = ifd + 2 + e * 12;
            if (p + 12 > end) {
                break;
            }
            if (u16(d, p, le) == 0x0112) {
                int v = (int) u16(d, p + 8, le);
                return v >= 1 && v <= 8 ? v : 1;
            }
        }
        return 1;
    }

    private static long u16(byte[] d, int p, boolean le) {
        return le ? ((d[p + 1] & 0xFF) << 8) | (d[p] & 0xFF) : ((d[p] & 0xFF) << 8) | (d[p + 1] & 0xFF);
    }

    private static long u32(byte[] d, int p, boolean le) {
        return le
            ? (u16(d, p + 2, true) << 16) | u16(d, p, true)
            : (u16(d, p, false) << 16) | u16(d, p + 2, false);
    }

    static BufferedImage applyOrientation(BufferedImage img, int orientation) {
        if (orientation == 1) {
            return img;
        }
        int w = img.getWidth();
        int h = img.getHeight();
        boolean swap = orientation >= 5;
        AffineTransform t = new AffineTransform();
        switch (orientation) {
            case 2 -> { t.scale(-1, 1); t.translate(-w, 0); }
            case 3 -> { t.translate(w, h); t.rotate(Math.PI); }
            case 4 -> { t.scale(1, -1); t.translate(0, -h); }
            case 5 -> t = new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> { t.translate(h, 0); t.rotate(Math.PI / 2); }
            case 7 -> t = new AffineTransform(0, -1, -1, 0, h, w);
            case 8 -> { t.translate(0, w); t.rotate(3 * Math.PI / 2); }
            default -> { return img; }
        }
        BufferedImage out = new BufferedImage(swap ? h : w, swap ? w : h, BufferedImage.TYPE_INT_ARGB);
        var g = out.createGraphics();
        try {
            g.drawImage(img, t, null);
        } finally {
            g.dispose();
        }
        return out;
    }
}
