#include <emscripten.h>
#include <ft2build.h>
#include FT_FREETYPE_H
#include FT_LCD_FILTER_H

/* The browser owns the font bytes for the lifetime of this face. */
static FT_Face face;
static int font_size;

EMSCRIPTEN_KEEPALIVE int pd_font_open(const unsigned char *bytes, int length)
{
    FT_Library library;
    if (FT_Init_FreeType(&library))
        return 0;
    if (FT_New_Memory_Face(library, bytes, length, 0, &face))
    {
        FT_Done_FreeType(library);
        return 0;
    }
    FT_Library_SetLcdFilter(library, FT_LCD_FILTER_DEFAULT);
    return 1;
}

EMSCRIPTEN_KEEPALIVE const int *pd_font_metrics(int size)
{
    static int metrics[2];
    if (font_size != size)
    {
        if (FT_Set_Pixel_Sizes(face, 0, size))
            return 0;
        font_size = size;
        metrics[0] = (face->size->metrics.ascender + 63) / 64;
        metrics[1] = metrics[0] - face->size->metrics.descender / 64;
    }
    return metrics;
}

EMSCRIPTEN_KEEPALIVE const int *pd_font_glyph(unsigned code)
{
    static int glyph[7];
    unsigned index = FT_Get_Char_Index(face, code);
    if (!index || FT_Load_Glyph(face, index, FT_LOAD_TARGET_LIGHT | FT_LOAD_NO_BITMAP)
        || FT_Render_Glyph(face->glyph, FT_RENDER_MODE_LCD))
        return 0;
    FT_GlyphSlot slot = face->glyph;
    glyph[0] = slot->bitmap_left;
    glyph[1] = slot->bitmap_top;
    glyph[2] = slot->bitmap.width / 3;
    glyph[3] = slot->bitmap.rows;
    glyph[4] = slot->bitmap.pitch;
    glyph[5] = (int)slot->bitmap.buffer;
    glyph[6] = (slot->advance.x + 32) / 64;
    return glyph;
}
