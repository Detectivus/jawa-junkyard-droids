/** Минимальные локальные типы WebCodecs: ImageDecoder ещё отсутствует в DOM lib некоторых версий TypeScript. */
export interface GifCrop {
    x: number;
    y: number;
    width: number;
    height: number;
}
interface GifVideoFrame {
    readonly duration: number | null;
    close(): void;
}

interface GifDecodeResult {
    readonly image: GifVideoFrame;
}

interface GifDecoderTrack {
    readonly frameCount: number;
}

interface GifDecoderTracks {
    readonly ready: Promise<void>;
    readonly selectedTrack: GifDecoderTrack | null;
}

interface GifImageDecoder {
    readonly tracks: GifDecoderTracks;
    decode(options: { frameIndex: number; completeFramesOnly?: boolean }): Promise<GifDecodeResult>;
    close(): void;
}

interface GifImageDecoderConstructor {
    new (init: { data: ArrayBuffer; type: string; preferAnimation?: boolean }): GifImageDecoder;
}

/**
 * Потоковое воспроизведение GIF в Canvas 2D через WebCodecs ImageDecoder.
 * В памяти удерживается только текущий кадр, а не весь набор кадров GIF.
 */
export class GifAnimation {
    private decoder: GifImageDecoder | null = null;
    private frameCount = 0;
    private frameIndex = 0;
    private currentFrame: ImageBitmap | null = null;
    private currentDurationMs = 100;
    private nextFrameAt = 0;
    private decoding = false;
    private generation = 0;
    private activeStartedAt = Number.NaN;
    private readonly loadedAt = performance.now();
    private loaded = false;

    private constructor(
        private readonly source: string,
        private readonly Decoder: GifImageDecoderConstructor
    ) {}

    static async load(source: string): Promise<GifAnimation> {
        // Обращаемся через globalThis и собственный тип, поскольку не все версии
        // TypeScript включают ImageDecoder в стандартную библиотеку DOM.
        const Decoder = (globalThis as typeof globalThis & {
            ImageDecoder?: GifImageDecoderConstructor;
        }).ImageDecoder;
        if (!Decoder) {
            throw new Error("Браузер не поддерживает WebCodecs ImageDecoder для GIF.");
        }

        const animation = new GifAnimation(source, Decoder);
        await animation.initialize();
        return animation;
    }

    private async initialize(): Promise<void> {
        const response = await fetch(this.source);
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${this.source}`);

        const data = await response.arrayBuffer();
        this.decoder = new this.Decoder({ data, type: "image/gif", preferAnimation: true });
        await this.decoder.tracks.ready;
        const track = this.decoder.tracks.selectedTrack;
        if (!track || track.frameCount < 1) {
            this.close();
            throw new Error(`GIF не содержит кадров: ${this.source}`);
        }

        this.frameCount = track.frameCount;
        await this.loadFrame(0);
        this.activeStartedAt = this.loadedAt;
        this.nextFrameAt = performance.now() + this.currentDurationMs;
        this.loaded = true;
    }

    private async loadFrame(index: number): Promise<void> {
        if (!this.decoder) return;
        const requestGeneration = ++this.generation;
        this.decoding = true;

        try {
            const result = await this.decoder.decode({ frameIndex: index, completeFramesOnly: true });
            let bitmap: ImageBitmap;
            let durationMs: number;
            try {
                bitmap = await createImageBitmap(result.image as unknown as ImageBitmapSource);
                durationMs = result.image.duration && result.image.duration > 0
                    ? result.image.duration / 1000
                    : 100;
            } finally {
                result.image.close();
            }

            // Если за время декодирования запросили другой кадр, не подменяем им текущий.
            if (requestGeneration !== this.generation) {
                bitmap.close();
                return;
            }

            this.currentFrame?.close();
            this.currentFrame = bitmap;
            this.frameIndex = index;
            this.currentDurationMs = Math.max(20, durationMs);
            this.nextFrameAt = performance.now() + this.currentDurationMs;
        } finally {
            if (requestGeneration === this.generation) this.decoding = false;
        }
    }

    draw(
        context: CanvasRenderingContext2D,
        x: number,
        y: number,
        width: number,
        height: number,
        startedAt: number,
        mode: "loop" | "once" | "hold",
        crop?: GifCrop
    ): void {
        if (!this.loaded || !this.currentFrame) return;

        const effectiveStart = startedAt || this.loadedAt;
        if (effectiveStart !== this.activeStartedAt) {
            this.activeStartedAt = effectiveStart;
            if (this.frameIndex !== 0 || this.decoding) void this.loadFrame(0);
            else this.nextFrameAt = performance.now() + this.currentDurationMs;
        }

        const now = performance.now();
        if (!this.decoding && now >= this.nextFrameAt) {
            const isLastFrame = this.frameIndex >= this.frameCount - 1;
            if (!(mode !== "loop" && isLastFrame)) {
                const nextIndex = isLastFrame ? 0 : this.frameIndex + 1;
                void this.loadFrame(nextIndex);
            }
        }

        const frame = this.currentFrame;
        if (!frame) return;

        if (crop) {
            // Для NPC координаты и размеры назначения уже рассчитаны относительно
            // исходного холста GIF. Не применяем второй contain-масштаб:
            // он повторно менял бы масштаб и центрировал каждый силуэт отдельно.
            context.drawImage(
                frame,
                crop.x,
                crop.y,
                crop.width,
                crop.height,
                x,
                y,
                width,
                height
            );
            return;
        }

        // Для остальных GIF (стрелки, таймер, доска) сохраняем contain-поведение.
        const imageRatio = frame.width / frame.height;
        const boxRatio = width / height;
        let drawWidth = width;
        let drawHeight = height;

        if (imageRatio > boxRatio) drawHeight = width / imageRatio;
        else drawWidth = height * imageRatio;

        context.drawImage(
            frame,
            0,
            0,
            frame.width,
            frame.height,
            x + (width - drawWidth) / 2,
            y + (height - drawHeight) / 2,
            drawWidth,
            drawHeight
        );
    }

    close(): void {
        this.generation++;
        this.decoder?.close();
        this.decoder = null;
        this.currentFrame?.close();
        this.currentFrame = null;
        this.loaded = false;
        this.decoding = false;
    }
}
