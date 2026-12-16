#include <emscripten.h>
#include "m_pd.h"
#include "g_canvas.h"

typedef struct _rosetta_definition
{
    t_object object;
    t_float signal;
} t_rosetta_definition;

static t_class *definition_class;
static t_class *import_class;

static void *definition_new(t_symbol *name, int argc, t_atom *argv)
{
    return pd_new(definition_class);
}

static void *import_new(t_symbol *name, int argc, t_atom *argv)
{
    return pd_new(import_class);
}

static void definition_ignore(t_rosetta_definition *x, t_symbol *selector, int argc, t_atom *argv)
{
    (void)x;
    (void)selector;
    (void)argc;
    (void)argv;
}

static void definition_dsp(t_rosetta_definition *x, t_signal **signals)
{
    (void)x;
    (void)signals;
}

EM_JS(int, rosetta_target, (const char *directory, const char *file,
    const char *name, char *buffer, int capacity), {
    const target = Module.onPdRosettaTarget?.(
        UTF8ToString(directory), UTF8ToString(file), UTF8ToString(name));
    if (!target) return 0;
    const size = lengthBytesUTF8(target) + 1;
    if (size <= capacity) stringToUTF8(target, buffer, capacity);
    return size;
});

t_binbuf *pd_browser_rosetta_expand(t_canvas *canvas, t_binbuf *original)
{
    int argc = binbuf_getnatom(original);
    t_atom *argv = binbuf_getvec(original);
    if (!argc || argv[0].a_type != A_SYMBOL)
        return 0;

    t_canvas *owner = canvas_getrootfor(canvas);
    const char *directory = canvas_getdir(owner)->s_name;
    const char *file = owner->gl_name->s_name;
    const char *name = atom_getsymbol(argv)->s_name;
    int size = rosetta_target(directory, file, name, 0, 0);
    if (!size)
        return 0;

    char *text = getbytes(size);
    if (!text)
        return 0;
    rosetta_target(directory, file, name, text, size);
    t_binbuf *serialized = binbuf_new();
    binbuf_text(serialized, text, size - 1);
    freebytes(text, size);
    t_binbuf *target = binbuf_new();
    binbuf_restore(target, binbuf_getnatom(serialized), binbuf_getvec(serialized));
    binbuf_free(serialized);
    if (argc > 1)
        binbuf_add(target, argc - 1, argv + 1);
    return target;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_rosetta_setup(void)
{
    definition_class = class_new(gensym("define"), (t_newmethod)definition_new,
        0, sizeof(t_rosetta_definition), CLASS_DEFAULT, A_GIMME, 0);
    CLASS_MAINSIGNALIN(definition_class, t_rosetta_definition, signal);
    class_addanything(definition_class, definition_ignore);
    class_addmethod(definition_class, (t_method)definition_dsp, gensym("dsp"), A_CANT, 0);
    import_class = class_new(gensym("import"), (t_newmethod)import_new, 0,
        sizeof(t_object), CLASS_NOINLET, A_GIMME, 0);
}
