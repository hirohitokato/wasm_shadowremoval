import { useEffect, useState } from 'react'

interface WebcamState {
  readonly stream: MediaStream | null
  readonly errorMessage: string | null
}

export function useWebcamStream(): WebcamState {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    let activeStream: MediaStream | null = null
    let mounted = true

    async function setup() {
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'environment',
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        })

        if (!mounted) {
          nextStream.getTracks().forEach((track) => track.stop())
          return
        }

        activeStream = nextStream
        setStream(nextStream)
        setErrorMessage(null)
      } catch {
        setErrorMessage(
          'Webカメラへアクセスできませんでした。ブラウザの権限設定をご確認ください。',
        )
      }
    }

    setup()

    return () => {
      mounted = false
      activeStream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  return {
    stream,
    errorMessage,
  }
}
