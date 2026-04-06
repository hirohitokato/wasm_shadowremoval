export interface ShadowRemovalFrameSource {
  readonly width: number
  readonly height: number
  readonly element: TexImageSource
}

export interface ShadowRemovalProcessingConfig {
  readonly blurRadius: number
  readonly correctionStrength: number
}

export interface ShadowRemovalProcessor {
  readonly canvas: HTMLCanvasElement
  configure(config: Partial<ShadowRemovalProcessingConfig>): void
  process(frame: ShadowRemovalFrameSource): void
  dispose(): void
}

export const defaultShadowRemovalConfig: ShadowRemovalProcessingConfig = {
  blurRadius: 10,
  correctionStrength: 1.15,
}
