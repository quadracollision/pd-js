/* Included by d_soundfile.c in the browser build. The project is already in
   MEMFS, so each transfer is bounded by the current Pd block and needs no
   disk thread. Keep Pd's path lookup, file headers, and sample conversion. */

static void browser_sf_close(t_readsf *x, int writing)
{
    if (x->x_sf.sf_fd < 0)
        return;
    if (writing)
        soundfile_finishwrite(x, x->x_filename, &x->x_sf,
            SFMAXFRAMES, x->x_frameswritten);
    sys_close(x->x_sf.sf_fd);
    x->x_sf.sf_fd = -1;
}

static size_t browser_sf_min(size_t a, size_t b)
{
    return a < b ? a : b;
}

static t_int *browser_readsf_perform(t_int *w)
{
    t_readsf *x = (t_readsf *)w[1];
    t_soundfile *sf = &x->x_sf;
    size_t offset = 0;
    if (x->x_state == STATE_STREAM)
    {
        int error = x->x_fileerror;
        while (sf->sf_fd >= 0 && offset < (size_t)x->x_vecsize)
        {
            size_t bytes = browser_sf_min(
                (x->x_vecsize - offset) * sf->sf_bytesperframe, x->x_bufsize);
            if (sf->sf_bytelimit >= 0)
                bytes = browser_sf_min(bytes, sf->sf_bytelimit);
            bytes -= bytes % sf->sf_bytesperframe;
            ssize_t got = bytes ? read(sf->sf_fd, x->x_buf, bytes) : 0;
            if (got < 0)
            {
                error = errno;
                break;
            }
            size_t frames = got / sf->sf_bytesperframe;
            soundfile_xferin_sample(sf, x->x_nchannels, x->x_vec, offset,
                (unsigned char *)x->x_buf, frames);
            offset += frames;
            if (sf->sf_bytelimit >= 0)
                sf->sf_bytelimit -= got;
            if (!got || (size_t)got < bytes || !sf->sf_bytelimit)
                break;
        }
        if (error || offset < (size_t)x->x_vecsize || !sf->sf_bytelimit)
        {
            if (error)
                object_sferror(x, "[readsf~]", x->x_filename, error, sf);
            browser_sf_close(x, 0);
            x->x_state = STATE_IDLE;
            clock_delay(x->x_clock, 0);
        }
    }
    for (int channel = 0; channel < x->x_nchannels; ++channel)
        memset(x->x_vec[channel] + offset, 0,
            (x->x_vecsize - offset) * sizeof(t_sample));
    return w + 2;
}

static t_int *browser_writesf_perform(t_int *w)
{
    t_readsf *x = (t_readsf *)w[1];
    t_soundfile *sf = &x->x_sf;
    if (x->x_state != STATE_STREAM || sf->sf_fd < 0)
        return w + 2;
    for (size_t offset = 0; offset < (size_t)x->x_vecsize;)
    {
        size_t frames = browser_sf_min(x->x_vecsize - offset,
            x->x_bufsize / sf->sf_bytesperframe);
        size_t bytes = frames * sf->sf_bytesperframe;
        memset(x->x_buf, 0, bytes);
        soundfile_xferout_sample(sf, x->x_nchannels, x->x_vec,
            (unsigned char *)x->x_buf, frames, offset, 1.);
        ssize_t wrote = write(sf->sf_fd, x->x_buf, bytes);
        if (wrote > 0)
            x->x_frameswritten += wrote / sf->sf_bytesperframe;
        if (wrote < 0 || (size_t)wrote != bytes)
        {
            object_sferror(x, "[writesf~]", x->x_filename,
                wrote < 0 ? errno : EIO, sf);
            browser_sf_close(x, 1);
            x->x_state = STATE_IDLE;
            break;
        }
        offset += frames;
    }
    return w + 2;
}
