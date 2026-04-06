import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../ui/button.tsx'
import { Card, CardContent, CardFooter, CardHeader } from '../ui/card.tsx'
import { useWebcamStream } from '../../hooks/use-webcam-stream.ts'
import {
  WebGLShadowRemovalProcessor,
  type ShadowRemovalDisplayOptions,
} from '../../features/shadow-removal/webgl/webgl-shadow-removal-processor.ts'
import { defaultShadowRemovalConfig } from '../../features/shadow-removal/domain/shadow-removal-processor.ts'

function downloadCanvasAsJpeg(canvas: HTMLCanvasElement) {
  const href = canvas.toDataURL('image/jpeg', 0.92)
  const anchor = document.createElement('a')
  const timestamp = new Date().toISOString().replaceAll(':', '-')

  anchor.href = href
  anchor.download = `shadow-removed-${timestamp}.jpg`
  anchor.click()
}

export function ShadowRemovalStudio() {
  type ComparisonMode = 'normal' | 'split'

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const resultCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const processorRef = useRef<WebGLShadowRemovalProcessor | null>(null)
  const animationFrameRef = useRef<number | null>(null)
  const displayOptionsRef = useRef<ShadowRemovalDisplayOptions>({
    enabled: true,
    comparisonMode: 'normal',
  })
  const [isRendering, setIsRendering] = useState(false)
  const [processorError, setProcessorError] = useState<string | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [blurRadius, setBlurRadius] = useState(defaultShadowRemovalConfig.blurRadius)
  const [correctionStrength, setCorrectionStrength] = useState(
    defaultShadowRemovalConfig.correctionStrength,
  )
  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>('normal')
  const { stream, errorMessage } = useWebcamStream()

  const currentError = errorMessage ?? processorError
  const canSave = useMemo(() => isRendering && !currentError, [currentError, isRendering])

  useEffect(() => {
    const video = videoRef.current

    if (!video || !stream) {
      return
    }

    video.srcObject = stream
    void video.play().catch(() => {
      setProcessorError(
        'ライブ映像の再生を開始できませんでした。ブラウザの自動再生設定をご確認ください。',
      )
    })
  }, [stream])

  const handleResultCanvasRef = useCallback((node: HTMLCanvasElement | null) => {
    resultCanvasRef.current = node

    processorRef.current?.dispose()
    processorRef.current = null

    if (!node) {
      return
    }

    try {
      const processor = new WebGLShadowRemovalProcessor(node)
      processor.configure({
        blurRadius: defaultShadowRemovalConfig.blurRadius,
        correctionStrength: defaultShadowRemovalConfig.correctionStrength,
      })
      processorRef.current = processor
      setProcessorError(null)
    } catch {
      setProcessorError(
        'WebGLが利用できないため陰影除去を開始できませんでした。対応ブラウザをご利用ください。',
      )
    }
  }, [])

  useEffect(() => {
    displayOptionsRef.current = {
      enabled,
      comparisonMode,
    }
  }, [comparisonMode, enabled])

  useEffect(() => {
    processorRef.current?.configure({
      blurRadius,
      correctionStrength,
    })
  }, [blurRadius, correctionStrength])

  useEffect(() => {
    const video = videoRef.current
    const processor = processorRef.current

    if (!video || !processor || currentError) {
      return
    }

    let stopped = false

    /**
     * React側はフレーム監視だけを担い、画像処理の詳細はWebGL実装へ委譲します。
     * こうしておくと、将来Electronや別SPAへ移植してもループ制御の差し替えで済みます。
     */
    const renderFrame = () => {
      if (stopped) {
        return
      }

      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        processor.process({
          width: video.videoWidth,
          height: video.videoHeight,
          element: video,
        }, displayOptionsRef.current)
        setIsRendering(true)
      }

      animationFrameRef.current = window.requestAnimationFrame(renderFrame)
    }

    animationFrameRef.current = window.requestAnimationFrame(renderFrame)

    return () => {
      stopped = true
      if (animationFrameRef.current !== null) {
        window.cancelAnimationFrame(animationFrameRef.current)
      }
    }
  }, [currentError])

  const resetControls = useCallback(() => {
    setEnabled(true)
    setComparisonMode('normal')
    setBlurRadius(defaultShadowRemovalConfig.blurRadius)
    setCorrectionStrength(defaultShadowRemovalConfig.correctionStrength)
  }, [])

  return (
    <main className="app-shell">
      <div className="app-frame">
        <header className="app-header">
          <span className="eyebrow">Live Shadow Removal</span>
          <h1>カメラ映像を、その場で陰影補正。</h1>
          <p className="lead">
            Webカメラのライブ映像をWebGLで高速に処理し、blurと割り算による陰影除去結果を
            フロントエンドだけで表示・保存できます。
          </p>
        </header>

        {currentError ? <p className="notice">{currentError}</p> : null}

        <section className="studio-grid" aria-label="ライブ映像と処理結果">
          <Card className="panel-card">
            <CardHeader>
              <div className="panel-head">
                <div className="panel-title">
                  <h2>ライブ映像</h2>
                  <p>ブラウザから取得したWebカメラ入力をそのまま表示します。</p>
                </div>
                <span className="status-chip" data-tone="live">
                  Live
                </span>
              </div>
            </CardHeader>
            <CardContent>
              <div className="preview-surface">
                <video ref={videoRef} autoPlay muted playsInline />
              </div>
            </CardContent>
            <CardFooter className="panel-footer">
              <p className="helper-text">入力映像はローカル環境内で処理され、外部送信はしません。</p>
            </CardFooter>
          </Card>

          <Card className="panel-card">
            <CardHeader>
              <div className="panel-head">
                <div className="panel-title">
                  <h2>陰影除去結果</h2>
                  <p>ぼかして推定した照明成分で割り算し、緩やかな影を補正します。</p>
                </div>
                <span className="status-chip" data-tone="processed">
                  WebGL
                </span>
              </div>
            </CardHeader>
            <CardContent>
              <div className="preview-surface">
                <canvas ref={handleResultCanvasRef} />
                {!isRendering ? (
                  <div className="preview-empty">
                    カメラの準備ができると、ここに陰影除去済みの映像が表示されます。
                  </div>
                ) : null}
              </div>
              <section className="tuning-panel" aria-label="ノイズ除去パラメータ">
                <div className="tuning-panel__header">
                  <h3>調整パネル</h3>
                  <Button variant="secondary" size="sm" onClick={resetControls}>
                    初期値へ戻す
                  </Button>
                </div>

                <label className="field-row" htmlFor="blur-radius">
                  <span className="field-row__label">ぼかし量</span>
                  <span className="value-chip">{blurRadius.toFixed(1)}</span>
                </label>
                <input
                  id="blur-radius"
                  className="control-slider"
                  type="range"
                  min={1}
                  max={30}
                  step={0.5}
                  value={blurRadius}
                  onChange={(event) => {
                    setBlurRadius(Number(event.target.value))
                  }}
                />

                <label className="field-row" htmlFor="correction-strength">
                  <span className="field-row__label">補正強度</span>
                  <span className="value-chip">{correctionStrength.toFixed(2)}</span>
                </label>
                <input
                  id="correction-strength"
                  className="control-slider"
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.05}
                  value={correctionStrength}
                  onChange={(event) => {
                    setCorrectionStrength(Number(event.target.value))
                  }}
                />

                <div className="field-row">
                  <span className="field-row__label">補正</span>
                  <button
                    type="button"
                    className="toggle-switch"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => {
                      setEnabled((previous) => !previous)
                    }}
                  >
                    <span className="toggle-switch__label">{enabled ? 'ON' : 'OFF'}</span>
                  </button>
                </div>

                <div className="field-row field-row--stacked">
                  <span className="field-row__label">比較表示</span>
                  <div className="segment-control" role="tablist" aria-label="比較モード">
                    <button
                      type="button"
                      className="segment-control__button"
                      data-active={comparisonMode === 'normal'}
                      onClick={() => {
                        setComparisonMode('normal')
                      }}
                    >
                      通常表示
                    </button>
                    <button
                      type="button"
                      className="segment-control__button"
                      data-active={comparisonMode === 'split'}
                      onClick={() => {
                        setComparisonMode('split')
                      }}
                    >
                      分割比較
                    </button>
                  </div>
                </div>
              </section>
            </CardContent>
            <CardFooter className="panel-footer">
              <p className="helper-text">
                保存時は、このキャンバスに表示されている現在フレームをJPGとして出力します。
              </p>
              <div className="control-row">
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (resultCanvasRef.current) {
                      downloadCanvasAsJpeg(resultCanvasRef.current)
                    }
                  }}
                  disabled={!canSave}
                >
                  JPGで保存
                </Button>
              </div>
            </CardFooter>
          </Card>
        </section>

        <Card className="algorithm-note">
          <CardContent>
            <p>
              実装はTypeScriptのインターフェイス越しにWebGLプロセッサを扱う設計にしてあり、
              UIからは「フレームを渡して結果を描く」責務だけに限定しています。これにより、
              後から別のレンダラや別プロダクトへ処理部分を移植しやすくしています。
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
