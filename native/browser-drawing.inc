/* Read Pd's typed drawing arguments before the desktop Tcl transport. */
#include <emscripten.h>
#include <stddef.h>

int pd_browser_capture_drawing;

EM_JS(void, browser_draw_command, (const char *method, const t_val *values,
    int count, int stride, int value_offset, int atom_stride, int atom_word,
    int float_type, int symbol_type, int word_stride), {
    const args = [];
    for (let i = 0; i < count; i++) {
        const slot = values + i * stride;
        const type = String.fromCharCode(HEAP32[slot >>> 2]);
        const size = HEAP32[(slot + 4) >>> 2];
        const payload = slot + value_offset;
        const word = payload >>> 2;
        const address = HEAPU32[word];
        switch (type) {
            case 'f': args.push(HEAPF64[payload >>> 3]); break;
            case 'i': args.push(HEAP32[word]); break;
            case 'k': args.push('#' + (address & 0xffffff).toString(16).padStart(6, '0')); break;
            case 'r':
            case 's': args.push(UTF8ToString(address)); break;
            case 'p': args.push(UTF8ToString(address, size)); break;
            case 'w':
            case 'W':
            case 'F': {
                const step = type === 'F' ? 1 : word_stride >>> 2;
                const offset = address >>> 2;
                const numbers = Array.from({ length: size }, (_, j) => HEAPF32[offset + j * step]);
                if (type === 'w') args.push(...numbers);
                else args.push(numbers);
                break;
            }
            case 'S':
            case 'R': {
                const offset = address >>> 2;
                args.push(Array.from({ length: size }, (_, j) => UTF8ToString(HEAPU32[offset + j])));
                break;
            }
            case 'A':
            case 'a': {
                const atoms = [];
                for (let j = 0; j < size; j++) {
                    const atom = address + atom_stride * j;
                    const atomType = HEAP32[atom >>> 2];
                    const w = (atom + atom_word) >>> 2;
                    if (atomType === float_type) atoms.push(HEAPF32[w]);
                    else if (atomType === symbol_type) atoms.push(UTF8ToString(HEAPU32[HEAPU32[w] >>> 2]));
                }
                if (type === 'A') args.push(atoms);
                else args.push(...atoms);
                break;
            }
            default: args.push(null);
        }
    }
    Module.onPdDraw?.(UTF8ToString(method), args);
});

static void browser_capture_command(const char *message, const char *format, va_list *args)
{
    if (!format || (message && strcmp(message, "pdtk_text_new") &&
        strcmp(message, "pdtk_text_set")))
        return;
    if (*format != GUI_VMESS__CANVAS)
        return;
    t_val local[32];
    size_t capacity = strlen(format);
    t_val *values = capacity <= sizeof(local) / sizeof(*local)
        ? local : getbytes(capacity * sizeof(*values));
    if (!values)
        return;
    int count = 0;
    for (const char *fmt = format; *fmt; fmt++)
    {
        t_val value = {0};
        if (va2value(*fmt, args, &value) && value.type != GUI_VMESS__IGNORE)
            values[count++] = value;
    }
    /* The caller already identified the canvas, so omit its address. */
    if (count > 1)
        browser_draw_command(message, values + 1, count - 1,
            sizeof(*values), offsetof(t_val, value), sizeof(t_atom),
            offsetof(t_atom, a_w), A_FLOAT, A_SYMBOL, sizeof(t_word));
    if (values != local)
        freebytes(values, capacity * sizeof(*values));
}
