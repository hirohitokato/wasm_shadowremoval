import {
  defaultShadowRemovalConfig,
  type ShadowRemovalFrameSource,
  type ShadowRemovalProcessingConfig,
  type ShadowRemovalProcessor,
} from '../domain/shadow-removal-processor.ts'
import {
  blurFragmentShaderSource,
  composeFragmentShaderSource,
  textureCopyFragmentShaderSource,
  vertexShaderSource,
} from './shaders.ts'

interface RenderProgram {
  readonly program: WebGLProgram
  readonly positionLocation: number
  readonly uvLocation: number
}

interface RenderTextures {
  readonly source: WebGLTexture
  readonly blurA: WebGLTexture
  readonly blurB: WebGLTexture
  readonly composed: WebGLTexture
}

export interface ShadowRemovalDisplayOptions {
  readonly enabled?: boolean
  readonly comparisonMode?: 'normal' | 'split'
}

const POSITION_DATA = new Float32Array([
  -1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, 1, 1, 1,
])

export class WebGLShadowRemovalProcessor implements ShadowRemovalProcessor {
  public readonly canvas: HTMLCanvasElement

  private readonly gl: WebGLRenderingContext
  private readonly frameBuffer: WebGLFramebuffer
  private readonly vertexBuffer: WebGLBuffer
  private readonly blurProgram: RenderProgram
  private readonly composeProgram: RenderProgram
  private readonly copyProgram: RenderProgram
  private readonly textures: RenderTextures
  private config: ShadowRemovalProcessingConfig
  private width = 0
  private height = 0

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    })

    if (!gl) {
      throw new Error('WebGLを初期化できませんでした。')
    }

    const frameBuffer = gl.createFramebuffer()
    const vertexBuffer = gl.createBuffer()

    if (!frameBuffer || !vertexBuffer) {
      throw new Error('WebGLの初期リソース生成に失敗しました。')
    }

    this.canvas = canvas
    this.gl = gl
    this.frameBuffer = frameBuffer
    this.vertexBuffer = vertexBuffer
    this.blurProgram = this.createProgram(
      vertexShaderSource,
      blurFragmentShaderSource,
    )
    this.composeProgram = this.createProgram(
      vertexShaderSource,
      composeFragmentShaderSource,
    )
    this.copyProgram = this.createProgram(
      vertexShaderSource,
      textureCopyFragmentShaderSource,
    )
    this.textures = {
      source: this.createTexture(),
      blurA: this.createTexture(),
      blurB: this.createTexture(),
      composed: this.createTexture(),
    }
    this.config = defaultShadowRemovalConfig

    this.prepareGeometry()
  }

  public configure(config: Partial<ShadowRemovalProcessingConfig>) {
    this.config = {
      ...this.config,
      ...config,
    }
  }

  public process(
    frame: ShadowRemovalFrameSource,
    options: ShadowRemovalDisplayOptions = {},
  ) {
    if (frame.width === 0 || frame.height === 0) {
      return
    }

    this.ensureSize(frame.width, frame.height)

    const { gl } = this

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1)
    gl.bindTexture(gl.TEXTURE_2D, this.textures.source)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      frame.element,
    )

    const enabled = options.enabled ?? true
    const comparisonMode = options.comparisonMode ?? 'normal'

    if (!enabled) {
      this.runCopyPass(this.textures.source)
      return
    }

    this.runBlurPass(this.textures.source, this.textures.blurA, 1, 0)
    this.runBlurPass(this.textures.blurA, this.textures.blurB, 0, 1)
    this.runComposePass(this.textures.composed)

    if (comparisonMode === 'split') {
      this.runSplitPass(this.textures.source, this.textures.composed, 0.5)
      return
    }

    this.runCopyPass(this.textures.composed)
  }

  public dispose() {
    const { gl } = this

    gl.deleteTexture(this.textures.source)
    gl.deleteTexture(this.textures.blurA)
    gl.deleteTexture(this.textures.blurB)
    gl.deleteTexture(this.textures.composed)
    gl.deleteFramebuffer(this.frameBuffer)
    gl.deleteBuffer(this.vertexBuffer)
    gl.deleteProgram(this.blurProgram.program)
    gl.deleteProgram(this.composeProgram.program)
    gl.deleteProgram(this.copyProgram.program)
  }

  private createProgram(
    vertexShaderSourceCode: string,
    fragmentShaderSourceCode: string,
  ): RenderProgram {
    const { gl } = this
    const vertexShader = this.compileShader(gl.VERTEX_SHADER, vertexShaderSourceCode)
    const fragmentShader = this.compileShader(
      gl.FRAGMENT_SHADER,
      fragmentShaderSourceCode,
    )
    const program = gl.createProgram()

    if (!program) {
      throw new Error('WebGLプログラムの生成に失敗しました。')
    }

    gl.attachShader(program, vertexShader)
    gl.attachShader(program, fragmentShader)
    gl.linkProgram(program)

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) ?? 'unknown link error'
      gl.deleteProgram(program)
      gl.deleteShader(vertexShader)
      gl.deleteShader(fragmentShader)
      throw new Error(`WebGLリンクに失敗しました: ${message}`)
    }

    gl.deleteShader(vertexShader)
    gl.deleteShader(fragmentShader)

    return {
      program,
      positionLocation: gl.getAttribLocation(program, 'aPosition'),
      uvLocation: gl.getAttribLocation(program, 'aUv'),
    }
  }

  private compileShader(type: number, source: string) {
    const { gl } = this
    const shader = gl.createShader(type)

    if (!shader) {
      throw new Error('WebGLシェーダーを作成できませんでした。')
    }

    gl.shaderSource(shader, source)
    gl.compileShader(shader)

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) ?? 'unknown shader error'
      gl.deleteShader(shader)
      throw new Error(`WebGLシェーダーのコンパイルに失敗しました: ${message}`)
    }

    return shader
  }

  private prepareGeometry() {
    const { gl } = this

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, POSITION_DATA, gl.STATIC_DRAW)
  }

  private createTexture() {
    const { gl } = this
    const texture = gl.createTexture()

    if (!texture) {
      throw new Error('WebGLテクスチャの生成に失敗しました。')
    }

    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

    return texture
  }

  private ensureSize(width: number, height: number) {
    if (this.width === width && this.height === height) {
      return
    }

    const { gl } = this

    this.width = width
    this.height = height
    this.canvas.width = width
    this.canvas.height = height
    gl.viewport(0, 0, width, height)

    for (const texture of Object.values(this.textures)) {
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        width,
        height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      )
    }
  }

  private useGeometry(program: RenderProgram) {
    const { gl } = this

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer)
    gl.enableVertexAttribArray(program.positionLocation)
    gl.vertexAttribPointer(program.positionLocation, 2, gl.FLOAT, false, 16, 0)
    gl.enableVertexAttribArray(program.uvLocation)
    gl.vertexAttribPointer(program.uvLocation, 2, gl.FLOAT, false, 16, 8)
  }

  /**
   * 陰影除去の核は「低周波の明るさだけをぼかして推定する」点にあります。
   * ここを独立パスにしておく理由は、移植先でMetalやWebGPUへ置き換える際も
   * 「入力テクスチャ -> ぼかし結果テクスチャ」を維持すればUI層を変えずに済むためです。
   */
  private runBlurPass(
    inputTexture: WebGLTexture,
    outputTexture: WebGLTexture,
    directionX: number,
    directionY: number,
  ) {
    const { gl } = this
    gl.useProgram(this.blurProgram.program)
    this.useGeometry(this.blurProgram)

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frameBuffer)
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      outputTexture,
      0,
    )

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, inputTexture)
    gl.uniform1i(
      gl.getUniformLocation(this.blurProgram.program, 'uTexture'),
      0,
    )
    gl.uniform2f(
      gl.getUniformLocation(this.blurProgram.program, 'uDirection'),
      directionX,
      directionY,
    )
    gl.uniform2f(
      gl.getUniformLocation(this.blurProgram.program, 'uTexelSize'),
      1 / this.width,
      1 / this.height,
    )
    gl.uniform1f(
      gl.getUniformLocation(this.blurProgram.program, 'uRadius'),
      this.config.blurRadius,
    )
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /**
   * ぼかした照明成分で元画像を割ることで、影のような緩やかな濃淡を相対化します。
   * この構造はアルゴリズムの意図が明快で、別環境に持って行くときも
   * 「元画像」と「照明推定結果」の2入力合成としてそのまま再実装できます。
   */
  private runComposePass(outputTexture: WebGLTexture) {
    const { gl } = this
    gl.useProgram(this.composeProgram.program)
    this.useGeometry(this.composeProgram)

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frameBuffer)
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      outputTexture,
      0,
    )

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.textures.source)
    gl.uniform1i(
      gl.getUniformLocation(this.composeProgram.program, 'uSourceTexture'),
      0,
    )

    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.textures.blurB)
    gl.uniform1i(
      gl.getUniformLocation(this.composeProgram.program, 'uBlurTexture'),
      1,
    )

    gl.uniform1f(
      gl.getUniformLocation(this.composeProgram.program, 'uStrength'),
      this.config.correctionStrength,
    )

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private runCopyPass(texture: WebGLTexture) {
    const { gl } = this
    gl.useProgram(this.copyProgram.program)
    this.useGeometry(this.copyProgram)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.width, this.height)
    gl.disable(gl.SCISSOR_TEST)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(
      gl.getUniformLocation(this.copyProgram.program, 'uTexture'),
      0,
    )

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private runSplitPass(
    leftTexture: WebGLTexture,
    rightTexture: WebGLTexture,
    splitRatio: number,
  ) {
    const { gl } = this
    const splitX = Math.floor(this.width * splitRatio)
    const leftWidth = Math.max(splitX, 0)
    const rightWidth = Math.max(this.width - splitX, 0)

    gl.useProgram(this.copyProgram.program)
    this.useGeometry(this.copyProgram)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.width, this.height)
    gl.enable(gl.SCISSOR_TEST)

    if (leftWidth > 0) {
      gl.scissor(0, 0, leftWidth, this.height)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, leftTexture)
      gl.uniform1i(
        gl.getUniformLocation(this.copyProgram.program, 'uTexture'),
        0,
      )
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    if (rightWidth > 0) {
      gl.scissor(splitX, 0, rightWidth, this.height)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, rightTexture)
      gl.uniform1i(
        gl.getUniformLocation(this.copyProgram.program, 'uTexture'),
        0,
      )
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    gl.disable(gl.SCISSOR_TEST)
  }
}
