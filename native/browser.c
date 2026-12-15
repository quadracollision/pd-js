#include <emscripten.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include "m_pd.h"
#include "m_imp.h"
#include "g_canvas.h"
#include "g_all_guis.h"
#include "g_undo.h"
#include "z_libpd.h"
#include "s_stuff.h"

EMSCRIPTEN_KEEPALIVE void *pd_browser_open_without_loadbang(const char *name, const char *directory)
{
    int previous = sys_noloadbang;
    sys_noloadbang = 1;
    void *canvas = libpd_openfile(name, directory);
    sys_noloadbang = previous;
    return canvas;
}

extern int pd_browser_source_position(const char **directory, const char **name);

EM_JS(void, browser_print_detail, (const char *text, int level, const char *display, const void *object,
    const char *directory, const char *file, int statement), {
    if (Module.onPdPrint) {
        const message = UTF8ToString(text);
        const source = statement < 0 ? undefined : {
            filename: UTF8ToString(directory) + '/' + UTF8ToString(file), statement,
        };
        Module.onPdPrint(message, level, display == text ? message : UTF8ToString(display), object, source);
    }
});

void pd_browser_print(const char *text, int level, const char *display, const void *object)
{
    const char *directory = NULL, *file = NULL;
    int statement = level <= 1 ? pd_browser_source_position(&directory, &file) : -1;
    browser_print_detail(text, level, display, object, directory, file, statement);
}

static void browser_print(const char *text)
{
    pd_browser_print(text, PD_NORMAL, text, NULL);
}

EM_JS(void, browser_connection_failed, (const char *name, const char *directory, const char *file,
    int from, int outlet, int to, int inlet, int statement), {
    Module.onPdConnectionFailed?.({ canvas: UTF8ToString(name), from, outlet, to, inlet },
        statement < 0 ? undefined : { filename: UTF8ToString(directory) + '/' + UTF8ToString(file), statement });
});

void pd_browser_connection_failed(t_canvas *canvas, int from, int outlet, int to, int inlet)
{
    const char *directory = NULL, *file = NULL;
    int statement = pd_browser_source_position(&directory, &file);
    browser_connection_failed(canvas->gl_name->s_name, directory, file, from, outlet, to, inlet, statement);
}

EM_JS(void, pd_browser_dialog, (const char *receiver, const char *path, int mode), {
    Module.onPdDialog?.(UTF8ToString(receiver), UTF8ToString(path), mode);
});

EM_JS(void, browser_midi, (int status, int channel, int first, int second), {
    if (status)
        Module.onPdMidi?.(channel >> 4, second < 0
            ? [status | (channel & 15), first]
            : [status | (channel & 15), first, second], false);
    else
        Module.onPdMidi?.(channel, [first], true);
});

static void midi_note(int channel, int note, int value)
{
    browser_midi(0x90, channel, note, value);
}

static void midi_control(int channel, int controller, int value)
{
    browser_midi(0xb0, channel, controller, value);
}

static void midi_program(int channel, int program)
{
    browser_midi(0xc0, channel, program, -1);
}

static void midi_bend(int channel, int value)
{
    value += 8192;
    browser_midi(0xe0, channel, value & 127, value >> 7);
}

static void midi_pressure(int channel, int value)
{
    browser_midi(0xd0, channel, value, -1);
}

static void midi_poly_pressure(int channel, int note, int value)
{
    browser_midi(0xa0, channel, note, value);
}

static void midi_byte(int port, int value)
{
    browser_midi(0, port, value, -1);
}

EM_JS(void, browser_object, (const t_gobj *object, int index, int x, int y, int width, int type,
    const char *name, const char *text, int length, int inlets, int outlets,
    int is_canvas, int abstraction), {
    Module.onPdObject(object, index, x, y, width, type, UTF8ToString(name),
        UTF8ToString(text, length), inlets, outlets, Boolean(is_canvas),
        Boolean(abstraction));
});

EM_JS(void, browser_connection, (int from, int outlet, int to, int inlet,
    int signal, int x1, int y1, int x2, int y2), {
    Module.onPdConnection(from, outlet, to, inlet, Boolean(signal), x1, y1, x2, y2);
});

EM_JS(void, browser_box_rect, (int x, int y, int width, int height,
    int font, int zoom, int character_width, int line_height), {
    Module.onPdBoxRect({ x, y, width, height, font, zoom, characterWidth: character_width, lineHeight: line_height });
});

EM_JS(void, browser_text, (const char *text, int length), {
    Module.onPdText(UTF8ToString(text, length));
});

EM_JS(void, browser_value, (int index, const char *value, int length,
    double number), {
    Module.onPdValue(index, value ? UTF8ToString(value, length) : number);
});

EM_JS(void, browser_widget, (int index, const char *label, int width,
    int height, double minimum, double maximum, int vertical, int logarithmic), {
    Module.onPdWidget(index, UTF8ToString(label), width, height, minimum,
        maximum, Boolean(vertical), Boolean(logarithmic));
});

EM_JS(void, browser_iem_widget, (const char *label), {
    Module.onPdIemWidget(UTF8ToString(label));
});

EM_JS(void, browser_object_scene, (int index, int iem, int x, int y, int width, int height,
    int advance, int line_height), {
    Module.onPdObjectScene(index, Boolean(iem), x, y, width, height, advance, line_height);
});

EM_JS(void, pd_browser_selected, (int index), {
    Module.onPdSelected(index);
});

EM_JS(void, pd_browser_find_index, (int index), {
    Module.onPdFindIndex(index);
});

EM_JS(void, pd_browser_draft_scene, (int x, int y, int right, int bottom,
    int advance, int lineHeight, int zoom), {
    Module.onPdDraftScene({ x, y, width: right - x, height: bottom - y, advance, lineHeight, zoom });
});

EM_JS(void, browser_graph, (int index, int width, int height, int label), {
    Module.onPdGraph(index, width, height, Boolean(label));
});

EM_JS(void, browser_canvas_properties, (int mode, int hide, double x1, double y1,
    double x2, double y2, int width, int height, int marginX, int marginY,
    double xUnit, double yUnit, int windowX, int windowY, int windowWidth, int windowHeight), {
    Module.onPdCanvasProperties({
        mode: ['canvas', 'graph', 'legacy'][mode], hideLabel: Boolean(hide),
        x1, y1, x2, y2, width, height, marginX, marginY, xUnit, yUnit,
        windowX, windowY, windowWidth, windowHeight,
    });
});

EM_JS(void, browser_axis, (int vertical, double from, double to, double point,
    double step, int major, double label_position), {
    Module.onPdAxis(Boolean(vertical), { from, to, point, step, major, labelPosition: label_position, labels: [] });
});

EM_JS(void, browser_axes_size, (int width, int height), {
    Module.onPdAxesSize(width, height);
});

EM_JS(void, browser_axis_label, (int vertical, double value, const char *text), {
    Module.onPdAxisLabel(Boolean(vertical), value, UTF8ToString(text));
});

EM_JS(void, browser_atom, (int index, const char *kind), {
    Module.onPdAtom(index, UTF8ToString(kind));
});

EM_JS(void, browser_decoration, (int index, int width, int height, const char *label,
    int lx, int ly, int font_size, int background, int foreground), {
    Module.onPdDecoration(index, width, height, UTF8ToString(label), lx, ly, font_size,
        background, foreground);
});

EM_JS(void, browser_array, (const char *name, int style, double color, double linewidth,
    const t_word *samples, int stride, int count, double x1, double x2,
    double y1, double y2, int columns), {
    const first = Math.max(0, Math.floor(Math.min(x1, x2)));
    const last = Math.min(count, 1 + Math.ceil(Math.max(x1, x2)));
    const cells = Math.max(1, Math.min(columns, last - first));
    const offset = samples >>> 2;
    const step = stride >>> 2;
    const valueAt = (index) => HEAPF32[offset + index * step];
    const points = [];
    if (last - first <= cells * 2) {
        for (let i = first; i < last; i++) points.push(i, valueAt(i));
    } else {
        for (let bucket = 0; bucket < cells; bucket++) {
            const start = first + Math.floor((last - first) * bucket / cells);
            const end = first + Math.floor((last - first) * (bucket + 1) / cells);
            let low = start, high = start;
            for (let i = start + 1; i < end; i++) {
                if (valueAt(i) < valueAt(low)) low = i;
                if (valueAt(i) > valueAt(high)) high = i;
            }
            if (low > high) [low, high] = [high, low];
            points.push(low, valueAt(low));
            if (low !== high) points.push(high, valueAt(high));
        }
    }
    Module.onPdArray(UTF8ToString(name), style, color, linewidth, x1, x2, y1, y2,
        Float64Array.from(points));
});

extern int garray_getname(t_garray *, t_symbol **);
extern t_scalar *garray_getscalar(t_garray *);
extern int pd_browser_garray_keep(t_garray *);
extern int pd_browser_garray_dialog(t_garray *, t_symbol *, int, int, int);
extern int pd_browser_capture_drawing;
extern void pd_browser_draw_iemgui(t_iemgui *, t_glist *, int);
extern void pd_browser_refresh_rtext(t_rtext *);
extern void pd_browser_draw_draft(t_glist *, t_text *, const char *, int, int, int);
extern void pd_browser_draw_new_box(t_glist *, int, int, int, const char *);
extern void text_getfont(t_text *, t_glist *, int *, int *, int *);

static int is_iem_widget(t_gobj *item)
{
    const t_widgetbehavior *behavior = pd_class(&item->g_pd)->c_wb;
    return behavior && behavior->w_visfn == iemgui_vis;
}

EM_JS(void, browser_scalar_view, (int x, int y, int width, int height), {
    Module.onPdScalarView(x, y, width, height);
});

EMSCRIPTEN_KEEPALIVE void pd_browser_install_hooks(void)
{
    libpd_set_printhook(browser_print);
    libpd_set_noteonhook(midi_note);
    libpd_set_controlchangehook(midi_control);
    libpd_set_programchangehook(midi_program);
    libpd_set_pitchbendhook(midi_bend);
    libpd_set_aftertouchhook(midi_pressure);
    libpd_set_polyaftertouchhook(midi_poly_pressure);
    libpd_set_midibytehook(midi_byte);
}

EMSCRIPTEN_KEEPALIVE int pd_browser_dsp_state(void)
{
    return pd_getdspstate();
}

EMSCRIPTEN_KEEPALIVE void pd_browser_load_vanilla(void)
{
    libpd_add_to_search_path("/vanilla");
}

static t_gobj *object_at(t_canvas *canvas, int index)
{
    if (index < 0)
        return NULL;
    t_gobj *object = canvas->gl_list;
    while (object && index-- > 0)
        object = object->g_next;
    return object;
}

EMSCRIPTEN_KEEPALIVE t_canvas *pd_browser_subcanvas(t_canvas *canvas, int index)
{
    t_gobj *object = object_at(canvas, index);
    return object && pd_class(&object->g_pd) == canvas_class
        ? (t_canvas *)object : NULL;
}

EMSCRIPTEN_KEEPALIVE t_canvas *pd_browser_canvas_document(t_canvas *canvas)
{
    return canvas_getrootfor(canvas);
}

EMSCRIPTEN_KEEPALIVE void pd_browser_canvas_properties(t_canvas *canvas)
{
    int mode = !canvas->gl_isgraph ? 0 : canvas->gl_goprect ? 1 : 2;
    browser_canvas_properties(mode, canvas->gl_hidetext,
        canvas->gl_x1, canvas->gl_y1, canvas->gl_x2, canvas->gl_y2,
        canvas->gl_pixwidth, canvas->gl_pixheight, canvas->gl_xmargin, canvas->gl_ymargin,
        mode ? 1 : glist_dpixtodx(canvas, 1), mode ? -1 : -glist_dpixtody(canvas, 1),
        canvas->gl_screenx1, canvas->gl_screeny1,
        canvas->gl_screenx2 - canvas->gl_screenx1, canvas->gl_screeny2 - canvas->gl_screeny1);
}

EMSCRIPTEN_KEEPALIVE void pd_browser_window_bounds(t_canvas *canvas, int x, int y,
    int width, int height)
{
    t_atom bounds[4];
    SETFLOAT(bounds, x);
    SETFLOAT(bounds + 1, y);
    SETFLOAT(bounds + 2, x + width);
    SETFLOAT(bounds + 3, y + height);
    pd_typedmess(&canvas->gl_pd, gensym("setbounds"), 4, bounds);
}

EMSCRIPTEN_KEEPALIVE int pd_browser_font_size(t_canvas *canvas)
{
    return glist_getfont(canvas);
}

EMSCRIPTEN_KEEPALIVE int pd_browser_zoom_factor(t_canvas *canvas)
{
    return canvas->gl_zoom;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_font(t_canvas *canvas, int font, int stretch, int axis)
{
    pd_vmess(&canvas->gl_pd, gensym("font"), "iii", font, stretch, axis);
    canvas_dirty(canvas_getrootfor(canvas), 1);
}

EMSCRIPTEN_KEEPALIVE void pd_browser_zoom(t_canvas *canvas, int zoom)
{
    int hadwindow = canvas->gl_havewindow;
    canvas->gl_havewindow = 1;
    pd_vmess(&canvas->gl_pd, gensym("zoom"), "i", zoom);
    canvas->gl_havewindow = hadwindow;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_canvas_scale(t_canvas *canvas, float xunit, float yunit)
{
    t_atom args[12];
    SETFLOAT(args, xunit);
    SETFLOAT(args + 1, yunit);
    SETFLOAT(args + 2, 0);
    SETFLOAT(args + 3, canvas->gl_x1);
    SETFLOAT(args + 4, canvas->gl_y1);
    SETFLOAT(args + 5, canvas->gl_x2);
    SETFLOAT(args + 6, canvas->gl_y2);
    SETFLOAT(args + 7, canvas->gl_pixwidth);
    SETFLOAT(args + 8, canvas->gl_pixheight);
    SETFLOAT(args + 9, canvas->gl_xmargin);
    SETFLOAT(args + 10, canvas->gl_ymargin);
    SETFLOAT(args + 11, 1);

    int hadwindow = canvas->gl_havewindow;
    canvas->gl_havewindow = 1;
    pd_typedmess(&canvas->gl_pd, gensym("donecanvasdialog"), 12, args);
    canvas->gl_havewindow = hadwindow;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_canvas_graph(t_canvas *canvas, int legacy,
    int hide, float x1, float y1, float x2, float y2,
    int width, int height, int margin_x, int margin_y)
{
    t_atom args[9];
    SETFLOAT(args, x1);
    SETFLOAT(args + 1, y1);
    SETFLOAT(args + 2, x2);
    SETFLOAT(args + 3, y2);
    SETFLOAT(args + 4, width);
    SETFLOAT(args + 5, height);
    SETFLOAT(args + 6, hide && !legacy ? 2 : 1);
    SETFLOAT(args + 7, margin_x);
    SETFLOAT(args + 8, margin_y);
    canvas_undo_add(canvas, UNDO_CANVAS_APPLY, "apply", canvas_undo_set_canvas(canvas));
    pd_typedmess(&canvas->gl_pd, gensym("coords"), legacy ? 7 : 9, args);
    canvas_dirty(canvas, 1);
}

EMSCRIPTEN_KEEPALIVE void pd_browser_graph_axes(t_canvas *canvas)
{
    if (!canvas->gl_isgraph || (!canvas->gl_xtick.k_lperb && !canvas->gl_ytick.k_lperb &&
        !canvas->gl_nxlabels && !canvas->gl_nylabels))
        return;
    browser_axes_size(canvas->gl_screenx2 - canvas->gl_screenx1,
        canvas->gl_screeny2 - canvas->gl_screeny1);
    browser_axis(0, canvas->gl_x1, canvas->gl_x2, canvas->gl_xtick.k_point,
        canvas->gl_xtick.k_inc, canvas->gl_xtick.k_lperb, canvas->gl_xlabely);
    browser_axis(1, canvas->gl_y1, canvas->gl_y2, canvas->gl_ytick.k_point,
        canvas->gl_ytick.k_inc, canvas->gl_ytick.k_lperb, canvas->gl_ylabelx);
    for (int i = 0; i < canvas->gl_nxlabels; i++)
    {
        const char *label = canvas->gl_xlabel[i]->s_name;
        browser_axis_label(0, atof(label), label);
    }
    for (int i = 0; i < canvas->gl_nylabels; i++)
    {
        const char *label = canvas->gl_ylabel[i]->s_name;
        browser_axis_label(1, atof(label), label);
    }
}

static t_symbol *atom_kind(t_object *object)
{
    t_binbuf *saved = binbuf_new();
    gobj_save(&object->ob_g, saved);
    t_symbol *kind = atom_getsymbolarg(1, binbuf_getnatom(saved), binbuf_getvec(saved));
    binbuf_free(saved);
    return kind;
}

static void describe_canvas(t_canvas *canvas, int embedded, int origin_x, int origin_y)
{
    int i = 0;
    for (t_gobj *item = canvas->gl_list; item; item = item->g_next, i++)
    {
        t_object *object = pd_checkobject(&item->g_pd);
        const char *name = class_getname(pd_class(&item->g_pd));
        int is_canvas = pd_class(&item->g_pd) == canvas_class;
        if (embedded && !gobj_shouldvis(item, canvas))
            continue;
        int x = object ? text_xpix(object, canvas) - origin_x : 0;
        int y = object ? text_ypix(object, canvas) - origin_y : 0;
        char *text = NULL;
        int length = 0;
        if (object && object->te_binbuf)
            binbuf_gettext(object->te_binbuf, &text, &length);
        browser_object(item, i, x, y, object ? object->te_width : 0,
            object ? object->te_type : -1, name, text, length,
            object ? obj_ninlets(object) : 0,
            object ? obj_noutlets(object) : 0, is_canvas,
            is_canvas && canvas_isabstraction((t_canvas *)item));
        if (is_iem_widget(item))
            browser_iem_widget(((t_iemgui *)item)->x_lab->s_name);
        if (object && !(is_canvas && ((t_canvas *)item)->gl_isgraph))
        {
            int left, top, right, bottom;
            gobj_getrect(item, canvas, &left, &top, &right, &bottom);
            int font, advance, line_height;
            text_getfont(object, canvas, &advance, &line_height, &font);
            browser_box_rect(left - origin_x, top - origin_y, right - left, bottom - top,
                font, glist_getzoom(canvas), advance, line_height);
        }
        if (!strcmp(name, "hsl"))
        {
            t_slider *slider = (t_slider *)item;
            browser_widget(i, slider->x_gui.x_lab->s_name, slider->x_gui.x_w,
                slider->x_gui.x_h, slider->x_min, slider->x_max,
                slider->x_orientation == vertical, slider->x_lin0_log1);
        }
        else if (!strcmp(name, "hradio"))
        {
            t_radio *radio = (t_radio *)item;
            browser_widget(i, radio->x_gui.x_lab->s_name, radio->x_gui.x_w,
                radio->x_gui.x_h, 0, radio->x_number - 1,
                radio->x_orientation == vertical, 0);
        }
        else if (!strcmp(name, "cnv"))
        {
            t_my_canvas *panel = (t_my_canvas *)item;
            t_iemgui *gui = &panel->x_gui;
            browser_decoration(i, panel->x_vis_w, panel->x_vis_h, gui->x_lab->s_name,
                gui->x_ldx, gui->x_ldy, gui->x_fontsize, gui->x_bcol, gui->x_lcol);
        }
        else if (object && object->te_type == T_ATOM)
            browser_atom(i, atom_kind(object)->s_name);
        if (text)
            freebytes(text, length);
        if (is_canvas && ((t_canvas *)item)->gl_isgraph)
        {
            t_canvas *child = (t_canvas *)item;
            int hadwindow = child->gl_havewindow;
            child->gl_havewindow = 0;
            browser_graph(i, child->gl_pixwidth * child->gl_zoom,
                child->gl_pixheight * child->gl_zoom, canvas_showtext(child));
            describe_canvas(child, 1, x + origin_x, y + origin_y);
            browser_graph(-1, 0, 0, 0);
            child->gl_havewindow = hadwindow;
        }
    }

    if (embedded)
        return;
    t_linetraverser lines;
    int mapped = canvas->gl_mapped;
    canvas->gl_mapped = 1;
    linetraverser_start(&lines, canvas);
    while (linetraverser_next(&lines))
        browser_connection(canvas_getindex(canvas, &lines.tr_ob->ob_g),
            lines.tr_outno, canvas_getindex(canvas, &lines.tr_ob2->ob_g),
            lines.tr_inno, obj_issignaloutlet(lines.tr_ob, lines.tr_outno),
            lines.tr_lx1, lines.tr_ly1, lines.tr_lx2, lines.tr_ly2);
    canvas->gl_mapped = mapped;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_describe(t_canvas *canvas)
{
    int hadwindow = canvas->gl_havewindow;
    canvas->gl_havewindow = 1;
    canvas_create_editor(canvas);
    describe_canvas(canvas, 0, 0, 0);
    canvas->gl_havewindow = hadwindow;
}

extern const char *pd_browser_receive_name(t_pd *object, int *literal);
extern t_glist *pd_browser_clone_canvas(t_gobj *object, int index);
extern int clone_get_n(t_gobj *object);

EM_JS(void, browser_receiver, (const char *name, int literal), {
    Module.onPdReceiver?.(UTF8ToString(name), Boolean(literal));
});

EMSCRIPTEN_KEEPALIVE void pd_browser_receivers(t_canvas *canvas)
{
    for (t_gobj *item = canvas->gl_list; item; item = item->g_next)
    {
        int literal;
        const char *name = pd_browser_receive_name(&item->g_pd, &literal);
        if (name && *name) browser_receiver(name, literal);
        if (pd_class(&item->g_pd) == canvas_class)
            pd_browser_receivers((t_canvas *)item);
        int instances = clone_get_n(item);
        for (int index = 0; index < instances; index++)
        {
            t_glist *voice = pd_browser_clone_canvas(item, index);
            if (voice) pd_browser_receivers(voice);
        }
    }
}

EMSCRIPTEN_KEEPALIVE void pd_browser_arrays(t_canvas *canvas, int columns)
{
    for (t_gobj *item = canvas->gl_list; item; item = item->g_next)
    {
        if (pd_class(&item->g_pd) != garray_class)
            continue;
        t_garray *array = (t_garray *)item;
        t_word *values;
        int length;
        if (!garray_getfloatwords(array, &length, &values))
            continue;
        t_scalar *scalar = garray_getscalar(array);
        t_template *template = template_findbyname(scalar->sc_template);
        t_symbol *name;
        int hidden = garray_getname(array, &name);
        int style = template_getfloat(template, gensym("style"), scalar->sc_vec, 0);
        t_float color = template_getfloat(template, gensym("color"), scalar->sc_vec, 0);
        t_float linewidth = template_getfloat(template, gensym("linewidth"), scalar->sc_vec, 0);
        browser_array(hidden ? "" : name->s_name, style, color, linewidth, values,
            sizeof(*values), length, canvas->gl_x1, canvas->gl_x2,
            canvas->gl_y1, canvas->gl_y2, columns);
    }
}

EM_JS(void, browser_array_editor, (const t_garray *array, const char *name, int length, int style,
    int keep, const t_word *values, int stride, int offset, int count), {
    const data = new Float32Array(count);
    for (let i = 0; i < count; i++)
        data[i] = HEAPF32[(values + stride * i) >>> 2];
    Module.onPdArrayEditor({ id: array, name: UTF8ToString(name), length, style,
        saveContents: Boolean(keep), offset, data });
});

static t_garray *array_at(t_canvas *canvas, int index)
{
    t_gobj *object = object_at(canvas, index);
    return object && pd_class(&object->g_pd) == garray_class ? (t_garray *)object : NULL;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_array_inspect(t_canvas *canvas, int index,
    int offset, int count)
{
    t_garray *array = array_at(canvas, index);
    t_word *samples;
    int length;
    if (!array || !garray_getfloatwords(array, &length, &samples) ||
        offset < 0 || count < 0)
        return 0;
    if (offset >= length)
        offset = count ? ((length - 1) / count) * count : 0;
    if (count > length - offset)
        count = length - offset;
    t_symbol *name;
    garray_getname(array, &name);
    t_scalar *scalar = garray_getscalar(array);
    int style = template_getfloat(template_findbyname(scalar->sc_template),
        gensym("style"), scalar->sc_vec, 1);
    browser_array_editor(array, name->s_name, length, style, pd_browser_garray_keep(array),
        samples + offset, sizeof(*samples), offset, count);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_array_edit(t_canvas *canvas, int index,
    const char *name, int size, int flags, int remove)
{
    t_garray *array = array_at(canvas, index);
    t_word *samples;
    int length;
    if (!array || !garray_getfloatwords(array, &length, &samples) || !*name ||
        size < 1 || size > INT_MAX / (int)sizeof(t_word))
        return 0;
    int changed = pd_browser_garray_dialog(array, gensym(name), size, flags, remove);
    if (changed)
        canvas_dirty(canvas, 1);
    return changed;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_array_write(t_canvas *canvas, int index, int offset,
    const t_float *values, int count)
{
    t_garray *array = array_at(canvas, index);
    t_word *samples;
    int length;
    if (!array || !garray_getfloatwords(array, &length, &samples) ||
        offset < 0 || offset >= length || count < 1)
        return 0;
    if (count > length - offset)
        count = length - offset;
    for (int i = 0; i < count; i++)
        samples[offset + i].w_float = values[i];
    garray_redraw(array);
    canvas_dirty(canvas, 1);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_array_pointer(t_canvas *canvas, int phase,
    float x_fraction, float y_fraction, int shift, int alt)
{
    if (!canvas->gl_isgraph)
        return 0;
    int width = canvas->gl_screenx2 - canvas->gl_screenx1;
    int height = canvas->gl_screeny2 - canvas->gl_screeny1;
    if (width <= 0 || height <= 0)
        return 0;
    int x = x_fraction * width;
    int y = y_fraction * height;
    int hadwindow = canvas->gl_havewindow;
    canvas->gl_havewindow = 1;
    int handled = 0;
    if (phase == 0)
    {
        canvas_create_editor(canvas);
        for (t_gobj *item = canvas->gl_list; item; item = item->g_next)
        {
            if (pd_class(&item->g_pd) == garray_class &&
                gobj_click(item, canvas, x, y, shift, alt, 0, 1))
            {
                handled = 1;
                break;
            }
        }
    }
    else if (canvas->gl_editor && canvas->gl_editor->e_onmotion == MA_PASSOUT &&
        canvas->gl_editor->e_motionfn)
    {
        t_editor *editor = canvas->gl_editor;
        void *grab = editor->e_grab ? &editor->e_grab->g_pd : NULL;
        if (x != editor->e_xwas || y != editor->e_ywas)
            editor->e_motionfn(grab, x - editor->e_xwas, y - editor->e_ywas, 0);
        editor->e_xwas = x;
        editor->e_ywas = y;
        if (phase == 2)
        {
            editor->e_motionfn(grab, 0, 0, 1);
            editor->e_onmotion = MA_NONE;
            editor->e_grab = NULL;
        }
        handled = 1;
    }
    canvas->gl_havewindow = hadwindow;
    return handled;
}

typedef struct _browser_scalar_operation {
    int phase, x, y, shift, alt, dbl, key;
} t_browser_scalar_operation;

static void show_scalars(t_canvas *canvas, int visible)
{
    for (t_gobj *item = canvas->gl_list; item; item = item->g_next)
        if (pd_class(&item->g_pd) == scalar_class)
            gobj_vis(item, canvas, visible);
}

/* Match Pd's window coordinates for a subpatch or an embedded graph. */
static int with_canvas_view(t_canvas *root, t_canvas *canvas, t_canvas *ancestor,
    int (*visit)(t_canvas *, t_canvas *, const void *), const void *data)
{
    int hadwindow = ancestor->gl_havewindow;
    int result = 0;
    ancestor->gl_havewindow = ancestor == root;
    if (ancestor == root)
        result = visit(root, canvas, data);
    else if (ancestor->gl_isgraph && ancestor->gl_owner)
        result = with_canvas_view(root, canvas, ancestor->gl_owner, visit, data);
    ancestor->gl_havewindow = hadwindow;
    return result;
}

static int scalar_view(t_canvas *root, t_canvas *canvas, const void *data)
{
    const t_browser_scalar_operation *operation = data;
    int result = 0;
    int left = canvas == root ? 0 : text_xpix(&canvas->gl_obj, canvas->gl_owner);
    int top = canvas == root ? 0 : text_ypix(&canvas->gl_obj, canvas->gl_owner);
    if (!operation)
    {
        browser_scalar_view(left, top, root->gl_screenx2 - root->gl_screenx1,
            root->gl_screeny2 - root->gl_screeny1);
        pd_browser_capture_drawing = 1;
        show_scalars(canvas, 1);
        pd_browser_capture_drawing = 0;
        /* Free temporary label geometry from the editor that created it. */
        show_scalars(canvas, 0);
    }
    else
    {
        canvas_create_editor(root);
        t_editor *editor = root->gl_editor;
        int x = left + operation->x, y = top + operation->y;
        if (operation->phase == 0)
        {
            glist_grab(root, 0, 0, 0, 0, 0);
            show_scalars(canvas, 1);
            for (t_gobj *item = canvas->gl_list; item; item = item->g_next)
                if (pd_class(&item->g_pd) == scalar_class &&
                    gobj_shouldvis(item, canvas) &&
                    gobj_click(item, canvas, x, y, operation->shift,
                        operation->alt, operation->dbl, 1))
                {
                    result = editor->e_keyfn ? 2 : 1;
                    break;
                }
            show_scalars(canvas, 0);
        }
        else if (operation->phase == 3)
        {
            if (editor->e_grab && editor->e_keyfn && operation->key)
            {
                editor->e_keyfn(editor->e_grab, &s_, operation->key);
                result = 1;
            }
        }
        else if (editor->e_onmotion == MA_PASSOUT && editor->e_motionfn)
        {
            void *grab = editor->e_grab ? &editor->e_grab->g_pd : NULL;
            if (x != editor->e_xwas || y != editor->e_ywas)
                editor->e_motionfn(grab, x - editor->e_xwas, y - editor->e_ywas, 0);
            editor->e_xwas = x;
            editor->e_ywas = y;
            if (operation->phase == 2)
            {
                editor->e_motionfn(grab, 0, 0, 1);
                editor->e_onmotion = MA_NONE;
                if (!editor->e_keyfn)
                    editor->e_grab = NULL;
            }
            result = 1;
        }
    }
    return result;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_scalars(t_canvas *root, t_canvas *canvas)
{
    for (t_gobj *item = canvas->gl_list; item; item = item->g_next)
        if (pd_class(&item->g_pd) == scalar_class)
        {
            with_canvas_view(root, canvas, canvas, scalar_view, NULL);
            return;
        }
}

EMSCRIPTEN_KEEPALIVE int pd_browser_scalar_pointer(t_canvas *root, t_canvas *canvas,
    int phase, int x, int y, int shift, int alt, int dbl, int key)
{
    t_browser_scalar_operation operation = {phase, x, y, shift, alt, dbl, key};
    return with_canvas_view(root, canvas, canvas, scalar_view, &operation);
}

typedef struct _browser_box_view {
    const int *selected;
    int count, editing, static_boxes;
} t_browser_box_view;

static int draw_boxes(t_canvas *root, t_canvas *canvas, const void *data)
{
    const t_browser_box_view *view = data;
    int mapped = root->gl_mapped;
    int editing = canvas->gl_edit;
    root->gl_mapped = 1;
    canvas->gl_edit = view->editing;
    pd_browser_capture_drawing = 1;
    int index = 0, selection = 0;
    for (t_gobj *item = canvas->gl_list; item; item = item->g_next, index++)
    {
        int selected = selection < view->count && view->selected[selection] == index;
        if (selected)
            selection++;
        t_object *object = pd_checkobject(&item->g_pd);
        if (!object || (pd_class(&item->g_pd) == canvas_class && ((t_canvas *)item)->gl_isgraph))
            continue;
        int iem = is_iem_widget(item);
        if (!iem && !view->static_boxes && object->te_type != T_ATOM && object->te_type != T_MESSAGE)
            continue;
        if (!iem)
        {
            t_rtext *rtext = glist_getrtext(canvas, object, 1);
            if (rtext)
                pd_browser_refresh_rtext(rtext);
        }
        if (!gobj_shouldvis(item, canvas))
            continue;
        int left, top, right, bottom;
        gobj_getrect(item, canvas, &left, &top, &right, &bottom);
        int advance = 0, line_height = 0, font;
        if (!iem)
            text_getfont(object, canvas, &advance, &line_height, &font);
        browser_object_scene(index, iem, left, top, right - left, bottom - top, advance, line_height);
        if (iem)
            pd_browser_draw_iemgui((t_iemgui *)item, canvas, selected);
        else
        {
            gobj_vis(item, canvas, 1);
            if (selected)
                gobj_select(item, canvas, 1);
            if (object->te_type == T_ATOM)
                sys_unqueuegui(item);
        }
    }
    pd_browser_capture_drawing = 0;
    canvas->gl_edit = editing;
    root->gl_mapped = mapped;
    return 0;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_boxes(t_canvas *root, t_canvas *canvas,
    const int *selected, int count, int editing, int static_boxes)
{
    t_browser_box_view view = {selected, count, editing, static_boxes};
    with_canvas_view(root, canvas, canvas, draw_boxes, &view);
}

static t_text *resizable_box(t_canvas *canvas, int index)
{
    t_gobj *item = object_at(canvas, index);
    t_text *text = item ? pd_checkobject(&item->g_pd) : NULL;
    if (!text || is_iem_widget(item) ||
        (pd_class(&item->g_pd) == canvas_class && ((t_canvas *)item)->gl_isgraph))
        return NULL;
    return text;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_box_draft(t_canvas *canvas, int index,
    int type, int x, int y, int columns, const char *buffer, int selected)
{
    t_gobj *item = index >= 0 && buffer ? object_at(canvas, index) : NULL;
    t_text *text = item ? pd_checkobject(&item->g_pd)
        : index >= 0 ? resizable_box(canvas, index) : NULL;
    if (index >= 0 ? !text : (!buffer || type < T_TEXT || type > T_MESSAGE))
        return 0;
    int window = canvas->gl_havewindow;
    int mapped = canvas->gl_mapped;
    int editing = canvas->gl_edit;
    canvas->gl_havewindow = canvas->gl_mapped = canvas->gl_edit = 1;
    canvas_create_editor(canvas);
    pd_browser_capture_drawing = 1;
    if (text)
        pd_browser_draw_draft(canvas, text, buffer, columns, selected, 0);
    else
        pd_browser_draw_new_box(canvas, type, x, y, buffer);
    pd_browser_capture_drawing = 0;
    canvas->gl_havewindow = window;
    canvas->gl_mapped = mapped;
    canvas->gl_edit = editing;
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_box_matches(t_canvas *canvas, int index,
    const t_gobj *expected)
{
    return object_at(canvas, index) == expected;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_resize_box(t_canvas *canvas, int index, int columns)
{
    t_text *text = resizable_box(canvas, index);
    if (!text)
        return 0;
    if (text->te_width != columns)
    {
        canvas_undo_add(canvas, UNDO_APPLY, "resize", canvas_undo_set_apply(canvas, index));
        text->te_width = columns;
        glist_retext(canvas, text);
        canvas_dirty(canvas, 1);
    }
    return 1;
}

typedef struct _browser_widget_event {
    int index, phase, x, y, shift, alt, key;
} t_browser_widget_event;

static int widget_event(t_canvas *root, t_canvas *canvas, const void *data)
{
    const t_browser_widget_event *event = data;
    t_gobj *item = object_at(canvas, event->index);
    t_object *object = item ? pd_checkobject(&item->g_pd) : NULL;
    if (!object || (!is_iem_widget(item) && object->te_type != T_ATOM))
        return 0;
    canvas_create_editor(root);
    t_editor *editor = root->gl_editor;
    if (!event->phase)
    {
        if (!gobj_shouldvis(item, canvas))
            return 0;
        int left, top, right, bottom;
        gobj_getrect(item, canvas, &left, &top, &right, &bottom);
        glist_grab(root, NULL, NULL, NULL, 0, 0);
        int hit = gobj_click(item, canvas, left + event->x, top + event->y,
            event->shift, event->alt, 0, 1);
        return hit && editor->e_grab == item && editor->e_keyfn ? 2 : hit;
    }
    if (editor->e_grab != item)
        return 0;
    if (event->phase == 3)
    {
        if (!editor->e_keyfn)
            return 0;
        editor->e_keyfn(item, &s_, event->key);
        if (!event->key && editor->e_grab == item)
            glist_grab(root, NULL, NULL, NULL, 0, 0);
        return 1;
    }
    if (editor->e_onmotion != MA_PASSOUT || !editor->e_motionfn)
        return 0;
    int left, top, right, bottom;
    gobj_getrect(item, canvas, &left, &top, &right, &bottom);
    int x = left + event->x, y = top + event->y;
    if (x != editor->e_xwas || y != editor->e_ywas)
        editor->e_motionfn(item, x - editor->e_xwas, y - editor->e_ywas, 0);
    if (object_at(canvas, event->index) != item || editor->e_grab != item)
        return 1;
    editor->e_xwas = x;
    editor->e_ywas = y;
    if (event->phase == 2)
    {
        editor->e_motionfn(item, 0, 0, 1);
        editor->e_onmotion = MA_NONE;
        if (!editor->e_keyfn)
            editor->e_grab = NULL;
    }
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_widget_event(t_canvas *root, t_canvas *canvas,
    int index, int phase, int x, int y, int shift, int alt, int key)
{
    t_browser_widget_event event = {index, phase, x, y, shift, alt, key};
    return with_canvas_view(root, canvas, canvas, widget_event, &event);
}

EMSCRIPTEN_KEEPALIVE void pd_browser_values(t_canvas *canvas)
{
    int index = 0;
    for (t_gobj *item = canvas->gl_list; item; item = item->g_next, index++)
    {
        t_object *object = pd_checkobject(&item->g_pd);
        const char *name = class_getname(pd_class(&item->g_pd));
        if (object && object->te_type == T_ATOM && object->te_binbuf)
        {
            char *text = NULL;
            int length = 0;
            binbuf_gettext(object->te_binbuf, &text, &length);
            browser_value(index, text ? text : "", length, 0);
            if (text)
                freebytes(text, length);
        }
        else if (!strcmp(name, "tgl"))
            browser_value(index, NULL, 0, ((t_toggle *)item)->x_on);
        else if (!strcmp(name, "hsl"))
            browser_value(index, NULL, 0, ((t_slider *)item)->x_fval);
        else if (!strcmp(name, "hradio"))
            browser_value(index, NULL, 0, ((t_radio *)item)->x_on);
        else if (!strcmp(name, "nbx"))
            browser_value(index, NULL, 0, ((t_my_numbox *)item)->x_val);
    }
}

EMSCRIPTEN_KEEPALIVE void pd_browser_source(t_canvas *canvas)
{
    t_binbuf *buffer = binbuf_new();
    char *text = NULL;
    int length = 0;
    void (*save)(t_canvas *, t_binbuf *) =
        (void (*)(t_canvas *, t_binbuf *))zgetfn(&canvas->gl_pd, gensym("saveto"));
    save(canvas, buffer);
    binbuf_gettext(buffer, &text, &length);
    browser_text(text, length);
    if (text)
        freebytes(text, length);
    binbuf_free(buffer);
}

EMSCRIPTEN_KEEPALIVE int pd_browser_save_as(t_canvas *canvas,
    const char *filename, const char *directory)
{
    t_symbol *name = gensym(filename), *parent = gensym(directory);
    pd_vmess(&canvas->gl_pd, gensym("savetofile"), "ssi", name, parent, 0);
    return canvas->gl_name == name && canvas_getdir(canvas) == parent;
}

static t_gobj *create_box(t_canvas *canvas, const char *kind,
    int x, int y, const t_binbuf *contents)
{
    int index = canvas_getindex(canvas, NULL);
    t_binbuf *arguments = binbuf_new();
    binbuf_addv(arguments, "ii", x, y);
    binbuf_addbinbuf(arguments, contents);
    pd_typedmess(&canvas->gl_pd, gensym(kind), binbuf_getnatom(arguments),
        binbuf_getvec(arguments));
    binbuf_free(arguments);
    return object_at(canvas, index);
}

static t_gobj *create_control(t_canvas *canvas, const char *kind, int x, int y)
{
    int width = !strcmp(kind, "floatatom") ? 5 :
        !strcmp(kind, "symbolatom") ? 10 : !strcmp(kind, "listbox") ? 20 : 0;
    t_binbuf *contents = binbuf_new();
    const char *selector = kind;
    if (width)
        binbuf_addv(contents, "iiiisssi", width, 0, 0, 0, &s_, &s_, &s_, 0);
    else
    {
        static const char *widgets[] = {
            "bng", "tgl", "nbx", "vsl", "hsl", "vradio", "hradio", "vu", "cnv"
        };
        size_t i;
        for (i = 0; i < sizeof(widgets) / sizeof(*widgets); i++)
            if (!strcmp(kind, widgets[i]))
                break;
        if (i == sizeof(widgets) / sizeof(*widgets))
        {
            binbuf_free(contents);
            return NULL;
        }
        binbuf_addv(contents, "s", gensym(kind));
        selector = "obj";
    }
    t_gobj *object = create_box(canvas, selector, x, y, contents);
    binbuf_free(contents);
    return object;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_control_draft(t_canvas *canvas, const char *kind)
{
    if (!strcmp(kind, "graph"))
    {
        int zoom = glist_getzoom(canvas);
        int width = zoom * GLIST_DEFGRAPHWIDTH, height = zoom * GLIST_DEFGRAPHHEIGHT;
        pd_browser_draft_scene(0, 0, width, height, 0, 0, zoom);
        pd_browser_capture_drawing = 1;
        pdgui_vmess(0, "crr iiiiiiiiii ri rr rk", canvas, "create", "line",
            0,0, 0,height, width,height, width,0, 0,0,
            "-width", zoom, "-capstyle", "projecting", "-fill", 0x0000ff);
        pd_browser_capture_drawing = 0;
        return 1;
    }
    /* A separate glist gives the built-in controls their normal layout and
       patch font without inserting a temporary object in the running patch. */
    t_canvas scratch = {0};
    t_editor editor = {0};
    t_pd *newest = pd_this->pd_newest;
    scratch.gl_pd = canvas_class;
    scratch.gl_owner = canvas;
    scratch.gl_havewindow = scratch.gl_edit = 1;
    scratch.gl_font = canvas->gl_font;
    scratch.gl_zoom = glist_getzoom(canvas);
    scratch.gl_editor = &editor;
    editor.e_glist = &scratch;
    t_gobj *item = create_control(&scratch, kind, 0, 0);
    pd_this->pd_newest = newest;
    if (!item)
        return 0;
    t_text *text = pd_checkobject(&item->g_pd);
    int left, top, right, bottom, advance = 0, leading = 0, font;
    int widget = is_iem_widget(item);
    if (!widget)
        text_getfont(text, &scratch, &advance, &leading, &font);
    gobj_getrect(item, &scratch, &left, &top, &right, &bottom);
    pd_browser_draft_scene(left, top, right, bottom, advance, leading, scratch.gl_zoom);
    scratch.gl_mapped = 1;
    pd_browser_capture_drawing = 1;
    if (widget)
        pd_browser_draw_iemgui((t_iemgui *)item, &scratch, 1);
    else
    {
        gobj_vis(item, &scratch, 1);
        gobj_select(item, &scratch, 1);
        sys_unqueuegui(item);
        t_rtext *rtext = glist_getrtext(&scratch, text, 0);
        if (rtext)
            rtext_free(rtext);
    }
    pd_browser_capture_drawing = 0;
    pd_free(&item->g_pd);
    return 1;
}

static t_canvas *create_graph(t_canvas *canvas, int x, int y, int end)
{
    canvas_setcurrent(canvas);
    t_canvas *graph = glist_addglist(canvas, &s_, 0, 1, end, -1, x, y,
        x + GLIST_DEFGRAPHWIDTH, y + GLIST_DEFGRAPHHEIGHT);
    canvas_unsetcurrent(canvas);
    return graph;
}

EMSCRIPTEN_KEEPALIVE const char *pd_browser_next_array_name(void)
{
    char name[32];
    t_symbol *symbol;
    int i = 1;
    do
    {
        snprintf(name, sizeof(name), "array%d", i++);
        symbol = gensym(name);
    } while (pd_findbyclass(symbol, garray_class));
    return symbol->s_name;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_create_array(t_canvas *canvas,
    const char *name, int length, int flags, int last_graph, int x, int y)
{
    int new_graph = !last_graph || !glist_findgraph(canvas);
    if (new_graph)
    {
        extern void pd_browser_record_create(t_canvas *, int);
        canvas_undo_add(canvas, UNDO_SEQUENCE_START, "create array", NULL);
        t_canvas *graph = create_graph(canvas, x, y, length);
        pd_browser_record_create(canvas, canvas_getindex(canvas, &graph->gl_gobj));
    }
    glist_arraydialog(canvas, gensym(name), length, flags, 1);
    if (new_graph)
        canvas_undo_add(canvas, UNDO_SEQUENCE_END, "create array", NULL);
}

EMSCRIPTEN_KEEPALIVE int pd_browser_create(t_canvas *canvas, const char *kind,
    int x, int y, const char *text)
{
    t_gobj *object;
    if (!strcmp(kind, "obj") || !strcmp(kind, "msg") || !strcmp(kind, "text"))
    {
        t_binbuf *contents = binbuf_new();
        binbuf_text(contents, text, strlen(text));
        object = create_box(canvas, kind, x, y, contents);
        binbuf_free(contents);
    }
    else if (!strcmp(kind, "graph"))
        object = &create_graph(canvas, x, y, 100)->gl_gobj;
    else
        object = create_control(canvas, kind, x, y);
    return object ? canvas_getindex(canvas, object) : -1;
}

typedef struct _browser_cord
{
    t_object *from;
    int outlet;
    t_object *to;
    int inlet;
} t_browser_cord;

static int compatible_cord(t_object *from, int outlet, t_object *to, int inlet)
{
    return outlet < obj_noutlets(from) && inlet < obj_ninlets(to) &&
        (!obj_issignaloutlet(from, outlet) || obj_issignalinlet(to, inlet));
}

static int replace_box(t_canvas *canvas, t_object *before, t_object *after)
{
    t_linetraverser lines;
    size_t count = 0;
    linetraverser_start(&lines, canvas);
    while (linetraverser_next(&lines))
        count++;
    t_browser_cord *cords = count ? getbytes(count * sizeof(*cords)) : NULL;
    if (count && !cords)
        return -4;
    linetraverser_start(&lines, canvas);
    size_t i = 0;
    while (linetraverser_next(&lines))
    {
        t_object *from = lines.tr_ob == before ? after : lines.tr_ob;
        t_object *to = lines.tr_ob2 == before ? after : lines.tr_ob2;
        if ((from == after || to == after) &&
            !compatible_cord(from, lines.tr_outno, to, lines.tr_inno))
        {
            freebytes(cords, count * sizeof(*cords));
            return -3;
        }
        cords[i++] = (t_browser_cord){lines.tr_ob, lines.tr_outno,
            lines.tr_ob2, lines.tr_inno};
    }

    /* Pd delivers messages in cord order. Reconnect whole outlets so that
       an existing fan-out keeps its order after one receiver is replaced. */
    for (size_t first = 0; first < count; )
    {
        size_t end = first;
        int affected = cords[first].from == before;
        do
        {
            affected |= cords[end].to == before;
            end++;
        }
        while (end < count && cords[end].from == cords[first].from &&
            cords[end].outlet == cords[first].outlet);
        if (affected)
        {
            for (i = first; i < end; i++)
                obj_disconnect(cords[i].from, cords[i].outlet,
                    cords[i].to, cords[i].inlet);
            for (i = first; i < end; i++)
                obj_connect(cords[i].from == before ? after : cords[i].from,
                    cords[i].outlet, cords[i].to == before ? after : cords[i].to,
                    cords[i].inlet);
        }
        first = end;
    }
    if (cords)
        freebytes(cords, count * sizeof(*cords));

    /* Keep the original box index and Pd's canvas traversal order. */
    t_gobj **position = &canvas->gl_list;
    while (*position != &before->ob_g)
        position = &(*position)->g_next;
    glist_delete(canvas, &before->ob_g);
    if (*position != &after->ob_g)
    {
        t_gobj **tail = position;
        while (*tail != &after->ob_g)
            tail = &(*tail)->g_next;
        *tail = after->ob_g.g_next;
        after->ob_g.g_next = *position;
        *position = &after->ob_g;
    }
    return 1;
}

static int edit_box_text(t_canvas *canvas, int index,
    const char *text, int restore)
{
    t_gobj *item = object_at(canvas, index);
    t_object *object = item ? pd_checkobject(&item->g_pd) : NULL;
    if (!object || object->te_type == T_ATOM)
        return -1;
    if (object->te_type != T_OBJECT)
    {
        binbuf_text(object->te_binbuf, text, strlen(text));
        glist_retext(canvas, object);
        return 1;
    }

    t_binbuf *contents = binbuf_new();
    binbuf_text(contents, text, strlen(text));
    int count = binbuf_getnatom(contents);
    if (!count && !restore)
    {
        binbuf_free(contents);
        return -1;
    }
    if (pd_class(&item->g_pd) == canvas_class &&
        !canvas_isabstraction((t_canvas *)item))
    {
        if (!binbuf_getnatom(object->te_binbuf) ||
            atom_getsymbol(binbuf_getvec(object->te_binbuf)) != gensym("pd") ||
            atom_getsymbol(binbuf_getvec(contents)) != gensym("pd"))
        {
            binbuf_free(contents);
            return -2;
        }
        pd_typedmess(&item->g_pd, gensym("rename"), count - 1, binbuf_getvec(contents) + 1);
        binbuf_free(object->te_binbuf);
        object->te_binbuf = contents;
        glist_retext(canvas, object);
        return 1;
    }

    int dsp = canvas_suspend_dsp();
    t_gobj *candidate = create_box(canvas, "obj", object->te_xpix,
        object->te_ypix, contents);
    binbuf_free(contents);
    t_object *replacement = candidate ? pd_checkobject(&candidate->g_pd) : NULL;
    if (replacement)
        replacement->te_width = object->te_width;
    int result = replacement ? replace_box(canvas, object, replacement) : -1;
    if (result > 0)
    {
        if (pd_class(&candidate->g_pd) == canvas_class)
            canvas_loadbang((t_canvas *)candidate);
        else if (zgetfn(&candidate->g_pd, gensym("loadbang")))
            pd_vmess(&candidate->g_pd, gensym("loadbang"), "f", LB_LOAD);
    }
    else if (candidate)
        glist_delete(canvas, candidate);
    canvas_resume_dsp(dsp);
    return result;
}

typedef struct _browser_box_text
{
    int index;
    char *text;
} t_browser_box_text;

static char *saved_box_text(t_canvas *canvas, int index)
{
    t_gobj *item = object_at(canvas, index);
    t_object *object = item ? pd_checkobject(&item->g_pd) : NULL;
    if (!object || !object->te_binbuf)
        return NULL;
    char *text;
    int length;
    binbuf_gettext(object->te_binbuf, &text, &length);
    text = resizebytes(text, length, length + 1);
    text[length] = 0;
    return text;
}

int pd_browser_undo_text(t_canvas *canvas, void *entry, int action)
{
    t_browser_box_text *edit = entry;
    if (action == UNDO_FREE)
    {
        freebytes(edit->text, strlen(edit->text) + 1);
        freebytes(edit, sizeof(*edit));
        return 1;
    }
    char *current = saved_box_text(canvas, edit->index);
    if (!current)
        return 0;
    if (edit_box_text(canvas, edit->index, edit->text, 1) != 1)
    {
        freebytes(current, strlen(current) + 1);
        return 0;
    }
    freebytes(edit->text, strlen(edit->text) + 1);
    edit->text = current;
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_edit_text(t_canvas *canvas, int index, const char *text)
{
    char *before = saved_box_text(canvas, index);
    if (!before)
        return -1;
    if (!strcmp(before, text))
    {
        freebytes(before, strlen(before) + 1);
        return 1;
    }
    int result = edit_box_text(canvas, index, text, 0);
    if (result == 1)
    {
        t_browser_box_text *entry = getbytes(sizeof(*entry));
        *entry = (t_browser_box_text){index, before};
        canvas_undo_add(canvas, UNDO_BROWSER_TEXT, "typing", entry);
        canvas_dirty(canvas, 1);
    }
    else freebytes(before, strlen(before) + 1);
    return result;
}

EMSCRIPTEN_KEEPALIVE const char *pd_browser_history_label(t_canvas *canvas, int redo)
{
    t_undo *undo = canvas_undo_get(canvas);
    if (!undo || !undo->u_last)
        return "";
    t_undo_action *entry = redo ? undo->u_last->next : undo->u_last;
    return entry && entry != undo->u_queue ? entry->name : "";
}

EMSCRIPTEN_KEEPALIVE int pd_browser_history(t_canvas *canvas, int redo)
{
    if (!*pd_browser_history_label(canvas, redo))
        return 0;
    canvas_create_editor(canvas);
    if (redo)
        canvas_undo_redo(canvas);
    else
        canvas_undo_undo(canvas);
    glist_noselect(canvas);
    return 1;
}

EMSCRIPTEN_KEEPALIVE void pd_browser_record_create(t_canvas *canvas, int index)
{
    canvas_create_editor(canvas);
    glist_noselect(canvas);
    glist_select(canvas, object_at(canvas, index));
    canvas_undo_add(canvas, UNDO_CREATE, "create", canvas_undo_set_create(canvas));
    glist_noselect(canvas);
    canvas_dirty(canvas, 1);
}

EMSCRIPTEN_KEEPALIVE int pd_browser_move(t_canvas *canvas, int index, int dx, int dy)
{
    t_gobj *item = object_at(canvas, index);
    if (!item || !pd_checkobject(&item->g_pd))
        return 0;
    if (!dx && !dy)
        return 1;
    canvas_create_editor(canvas);
    glist_noselect(canvas);
    glist_select(canvas, item);
    canvas_undo_add(canvas, UNDO_MOTION, "motion", canvas_undo_set_move(canvas, 1));
    glist_noselect(canvas);
    gobj_displace(item, canvas, dx, dy);
    canvas_dirty(canvas, 1);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_delete(t_canvas *canvas, int index)
{
    t_gobj *item = object_at(canvas, index);
    if (!item || !pd_checkobject(&item->g_pd))
        return 0;
    int dsp = canvas_suspend_dsp();
    extern void pd_browser_record_clear(t_canvas *);
    canvas_create_editor(canvas);
    glist_noselect(canvas);
    glist_select(canvas, item);
    pd_browser_record_clear(canvas);
    glist_delete(canvas, item);
    canvas_dirty(canvas, 1);
    canvas_resume_dsp(dsp);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_wire(t_canvas *canvas, int from, int outlet,
    int to, int inlet, int connect, int record)
{
    t_gobj *source = object_at(canvas, from);
    t_gobj *target = object_at(canvas, to);
    t_object *sender = source ? pd_checkobject(&source->g_pd) : NULL;
    t_object *receiver = target ? pd_checkobject(&target->g_pd) : NULL;
    if (!sender || !receiver || outlet < 0 || inlet < 0 ||
        outlet >= obj_noutlets(sender) || inlet >= obj_ninlets(receiver) ||
        (connect && obj_issignaloutlet(sender, outlet) && !obj_issignalinlet(receiver, inlet)))
        return 0;
    if (canvas_isconnected(canvas, sender, outlet, receiver, inlet) == connect)
        return 0;
    int dsp = canvas_suspend_dsp();
    if (connect)
        canvas_connect(canvas, from, outlet, to, inlet);
    else
        canvas_disconnect(canvas, from, outlet, to, inlet);
    if (record)
        canvas_undo_add(canvas, connect ? UNDO_CONNECT : UNDO_DISCONNECT,
            connect ? "connect" : "disconnect",
            canvas_undo_set_connect(canvas, from, outlet, to, inlet));
    canvas_dirty(canvas, 1);
    canvas_resume_dsp(dsp);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_click(t_canvas *canvas, int index)
{
    t_gobj *item = object_at(canvas, index);
    t_object *object = item ? pd_checkobject(&item->g_pd) : NULL;
    if (!object)
        return 0;
    return gobj_click(item, canvas, object->te_xpix + 2,
        object->te_ypix + 2, 0, 0, 0, 1);
}

EMSCRIPTEN_KEEPALIVE int pd_browser_float(t_canvas *canvas, int index, float value)
{
    t_gobj *item = object_at(canvas, index);
    t_object *object = item ? pd_checkobject(&item->g_pd) : NULL;
    if (!object)
        return 0;
    pd_float(&item->g_pd, value);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pd_browser_atom_input(t_canvas *canvas, int index, const char *text)
{
    t_gobj *item = object_at(canvas, index);
    t_object *object = item ? pd_checkobject(&item->g_pd) : NULL;
    if (!object || object->te_type != T_ATOM)
        return 0;
    t_symbol *kind = atom_kind(object);
    if (kind == gensym("symbolatom"))
        pd_symbol(&item->g_pd, gensym(text));
    else if (kind == gensym("listbox"))
    {
        t_binbuf *buffer = binbuf_new();
        binbuf_text(buffer, text, strlen(text));
        pd_list(&item->g_pd, &s_list, binbuf_getnatom(buffer), binbuf_getvec(buffer));
        binbuf_free(buffer);
    }
    else return 0;
    return 1;
}
