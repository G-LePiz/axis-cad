package local.fieldcad.editor;

import java.io.IOException;
import java.io.InputStream;

final class CopyCheck {
    // Compare sequentially so large drawings need no second full-size byte array.
    static boolean matches(InputStream input, byte[] expected) throws IOException {
        if (input == null) throw new IOException("No readable document");
        byte[] block = new byte[32768];
        int offset = 0;
        while (offset < expected.length) {
            int count = input.read(block, 0, Math.min(block.length, expected.length - offset));
            if (count < 0) return false;
            if (count == 0) throw new IOException("Read stalled");
            for (int i = 0; i < count; ++i) {
                if (block[i] != expected[offset + i]) return false;
            }
            offset += count;
        }
        return input.read() == -1;
    }
}
