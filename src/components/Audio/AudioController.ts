/**
 * AudioController — централизованное управление музыкой, голосами и SFX.
 * Все пути относительные к public/assets/audio.
 * Отсутствие отдельного звука не должно ломать игровой процесс.
 */
export class AudioController {
    private context: AudioContext | null = null;
    private enabled = true;
    private unlocked = false;
    private musicSource: AudioBufferSourceNode | null = null;
    private readonly buffers = new Map<string, AudioBuffer>();
    private readonly loading = new Map<string, Promise<AudioBuffer | null>>();

    private readonly paths = {
        theme: "/assets/audio/music/main-theme.mp3",
        music1: "/assets/audio/music/main-sound-1.mp3",
        music2: "/assets/audio/music/main-sound-2.mp3",
        click: "/assets/audio/sfx/click.mp3",
        droid: "/assets/audio/sfx/droid.mp3",
        fail: "/assets/audio/sfx/fail.mp3",
        reward: "/assets/audio/sfx/reward.mp3",
        mumbling: "/assets/audio/voices/mumbling.mp3",
        explain: "/assets/audio/voices/explain.mp3",
        laugh: "/assets/audio/voices/laugh.mp3",
        scolding: "/assets/audio/voices/scolding.mp3",
        exclamation: "/assets/audio/voices/exclamation.mp3",
        angry: "/assets/audio/voices/angry.mp3"
    } as const;

    /**
     * Загружает и декодирует музыкальный буфер заранее, пока отображается экран
     * загрузки. Воспроизведение всё равно начнётся только после жеста пользователя.
     */
    prepare(): void {
        const ctx = this.ensureContext();
        if (!ctx) return;
        void this.loadBuffer(this.paths.theme).then(() => {
            if (this.enabled && this.unlocked) void this.startMusic();
        });
    }

    async unlock(): Promise<void> {
        if (!this.enabled) return;
        const ctx = this.ensureContext();
        if (!ctx) return;
        try {
            // resume вызывается непосредственно из пользовательского жеста.
            await ctx.resume();
            this.unlocked = ctx.state === "running";
            if (this.unlocked) void this.startMusic();
        } catch (error) {
            console.warn("Не удалось активировать аудио:", error);
        }
    }

    setEnabled(enabled: boolean): void {
        this.enabled = enabled;
        if (!enabled) this.stopMusic();
        else if (this.unlocked) this.startMusic();
    }

    async startMusic(): Promise<void> {
        if (!this.enabled || !this.unlocked || this.musicSource) return;
        const ctx = this.ensureContext();
        if (!ctx) return;
        const buffer = await this.loadBuffer(this.paths.theme);
        if (!buffer || !this.enabled || !this.unlocked || this.musicSource) return;
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = buffer;
        source.loop = true;
        gain.gain.value = 0.24;
        source.connect(gain);
        gain.connect(ctx.destination);
        source.onended = () => { if (this.musicSource === source) this.musicSource = null; };
        this.musicSource = source;
        source.start(0);
    }

    stopMusic(): void {
        if (!this.musicSource) return;
        try { this.musicSource.stop(); } catch { /* already stopped */ }
        this.musicSource.disconnect();
        this.musicSource = null;
    }

    playClick(): void { void this.playSfx(this.paths.click, 0.55); }
    playDroid(): void { void this.playSfx(this.paths.droid); }
    playFailure(): void { void this.playSfx(this.paths.fail); }
    playSuccess(): void { void this.playSfx(this.paths.reward); }
    playTimeout(): void { void this.playSfx(this.paths.angry); }
    playIntro(): void { void this.playSfx(this.paths.explain, 0.75); }
    playMumbling(): void { void this.playSfx(this.paths.mumbling, 0.55); }
    playLaugh(): void { void this.playSfx(this.paths.laugh); }
    playScolding(): void { void this.playSfx(this.paths.scolding); }
    playExclamation(): void { void this.playSfx(this.paths.exclamation); }

    /** Дополнительные музыкальные дорожки доступны для будущих сцен. */
    playAlternateMusic(track: 1 | 2): void {
        void this.playSfx(track === 1 ? this.paths.music1 : this.paths.music2, 0.35);
    }

    private ensureContext(): AudioContext | null {
        if (!this.enabled) return null;
        try { this.context ??= new AudioContext(); return this.context; }
        catch (error) { console.warn("Web Audio API недоступен:", error); return null; }
    }

    private async loadBuffer(path: string): Promise<AudioBuffer | null> {
        const cached = this.buffers.get(path);
        if (cached) return cached;
        const pending = this.loading.get(path);
        if (pending) return pending;
        const request = (async () => {
            const ctx = this.ensureContext();
            if (!ctx) return null;
            try {
                const response = await fetch(path);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const decoded = await ctx.decodeAudioData(await response.arrayBuffer());
                this.buffers.set(path, decoded);
                return decoded;
            } catch (error) {
                console.warn(`Аудиофайл не загружен: ${path}`, error);
                return null;
            } finally { this.loading.delete(path); }
        })();
        this.loading.set(path, request);
        return request;
    }

    private async playSfx(path: string, volume = 0.8): Promise<void> {
        if (!this.enabled) return;
        const ctx = this.ensureContext();
        if (!ctx) return;
        try {
            if (ctx.state === "suspended") await ctx.resume();
            this.unlocked = ctx.state === "running";
            if (!this.unlocked) return;
            const buffer = await this.loadBuffer(path);
            if (!buffer || !this.enabled) return;
            const source = ctx.createBufferSource();
            const gain = ctx.createGain();
            source.buffer = buffer;
            gain.gain.value = volume;
            source.connect(gain);
            gain.connect(ctx.destination);
            source.onended = () => { source.disconnect(); gain.disconnect(); };
            source.start(0);
        } catch (error) { console.warn(`Не удалось воспроизвести звук: ${path}`, error); }
    }
}
