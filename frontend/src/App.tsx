import { useState, useRef } from 'react'
import { api } from './api/client'
import type { StatusResponse } from './api/client'
import './App.css'

interface GenerationState {
  status: 'idle' | 'uploading' | 'generating' | 'complete' | 'error'
  progress: number
  message: string
  videoUrl?: string
  jobId?: string
}

const STATUS_MESSAGES: Record<StatusResponse['status'], string> = {
  pending: 'Queuing job...',
  starting_pod: 'Starting GPU pod (this may take 1-2 minutes)...',
  uploading: 'Uploading files to ComfyUI...',
  generating: 'Generating video...',
  complete: 'Video generated!',
  error: 'Generation failed',
};

const STATUS_PROGRESS: Record<StatusResponse['status'], number> = {
  pending: 10,
  starting_pod: 20,
  uploading: 40,
  generating: 60,
  complete: 100,
  error: 0,
};

function App() {
  const [image, setImage] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [audio, setAudio] = useState<File | null>(null)
  const [audioName, setAudioName] = useState<string | null>(null)
  const [generation, setGeneration] = useState<GenerationState>({
    status: 'idle',
    progress: 0,
    message: ''
  })

  const imageInputRef = useRef<HTMLInputElement>(null)
  const audioInputRef = useRef<HTMLInputElement>(null)

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      setImage(file)
      const reader = new FileReader()
      reader.onload = (e) => setImagePreview(e.target?.result as string)
      reader.readAsDataURL(file)
    }
  }

  const handleAudioChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      setAudio(file)
      setAudioName(file.name)
    }
  }

  const handleGenerate = async () => {
    if (!image || !audio) {
      alert('Please upload both an image and audio file')
      return
    }

    setGeneration({ status: 'uploading', progress: 5, message: 'Submitting job...' })

    try {
      // Start generation via API
      const { jobId } = await api.generate(image, audio)

      // Poll for completion with progress updates
      const videoUrl = await api.waitForCompletion(jobId, (status) => {
        setGeneration({
          status: status.status === 'complete' ? 'complete' :
            status.status === 'error' ? 'error' : 'generating',
          progress: STATUS_PROGRESS[status.status] || 50,
          message: STATUS_MESSAGES[status.status] || 'Processing...',
          jobId,
        })
      })

      setGeneration({
        status: 'complete',
        progress: 100,
        message: 'Video generated!',
        videoUrl,
        jobId,
      })
    } catch (error) {
      setGeneration(prev => ({
        ...prev,
        status: 'error',
        progress: 0,
        message: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
      }))
    }
  }

  const handleRetry = async () => {
    if (!generation.jobId) {
      // No job ID, need to start over
      handleGenerate()
      return
    }

    setGeneration(prev => ({
      ...prev,
      status: 'generating',
      progress: 10,
      message: 'Retrying...'
    }))

    try {
      // Reset the job on the server
      await api.retry(generation.jobId)

      // Poll for completion
      const videoUrl = await api.waitForCompletion(generation.jobId, (status) => {
        setGeneration(prev => ({
          ...prev,
          status: status.status === 'complete' ? 'complete' :
            status.status === 'error' ? 'error' : 'generating',
          progress: STATUS_PROGRESS[status.status] || 50,
          message: STATUS_MESSAGES[status.status] || 'Processing...',
        }))
      })

      setGeneration(prev => ({
        ...prev,
        status: 'complete',
        progress: 100,
        message: 'Video generated!',
        videoUrl,
      }))
    } catch (error) {
      setGeneration(prev => ({
        ...prev,
        status: 'error',
        progress: 0,
        message: `Retry failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      }))
    }
  }

  const handleReset = () => {
    setImage(null)
    setImagePreview(null)
    setAudio(null)
    setAudioName(null)
    setGeneration({ status: 'idle', progress: 0, message: '' })
  }

  return (
    <div className="app">
      <header className="header">
        <h1>🎬 InfiniteTalk</h1>
        <p>Generate talking videos from any image</p>
      </header>

      <main className="main">
        <div className="upload-section">
          {/* Image Upload */}
          <div
            className={`upload-box ${imagePreview ? 'has-file' : ''}`}
            onClick={() => imageInputRef.current?.click()}
          >
            {imagePreview ? (
              <img src={imagePreview} alt="Preview" className="preview-image" />
            ) : (
              <div className="upload-placeholder">
                <span className="upload-icon">🖼️</span>
                <span>Click to upload image</span>
              </div>
            )}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageChange}
              hidden
            />
          </div>

          {/* Audio Upload */}
          <div
            className={`upload-box ${audioName ? 'has-file' : ''}`}
            onClick={() => audioInputRef.current?.click()}
          >
            {audioName ? (
              <div className="audio-preview">
                <span className="audio-icon">🎵</span>
                <span className="audio-name">{audioName}</span>
              </div>
            ) : (
              <div className="upload-placeholder">
                <span className="upload-icon">🎙️</span>
                <span>Click to upload audio</span>
              </div>
            )}
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              onChange={handleAudioChange}
              hidden
            />
          </div>
        </div>

        {/* Generate Button */}
        <div className="action-section">
          {generation.status === 'idle' ? (
            <button
              className="generate-btn"
              onClick={handleGenerate}
              disabled={!image || !audio}
            >
              ✨ Generate Video
            </button>
          ) : generation.status === 'complete' ? (
            <button className="reset-btn" onClick={handleReset}>
              🔄 Start Over
            </button>
          ) : (
            <div className="progress-section">
              <div className="progress-bar">
                <div
                  className="progress-fill"
                  style={{ width: `${generation.progress}%` }}
                />
              </div>
              <span className="progress-text">{generation.message}</span>
            </div>
          )}
        </div>

        {/* Video Result */}
        {generation.videoUrl && (
          <div className="result-section">
            <video
              src={generation.videoUrl}
              controls
              autoPlay
              loop
              className="result-video"
            />
            <a
              href={generation.videoUrl}
              download="infinitetalk_output.mp4"
              className="download-btn"
            >
              ⬇️ Download Video
            </a>
          </div>
        )}

        {/* Error Message */}
        {generation.status === 'error' && (
          <div className="error-section">
            <p>{generation.message}</p>
            <div className="error-buttons">
              <button className="retry-btn" onClick={handleRetry}>🔄 Retry</button>
              <button className="reset-btn" onClick={handleReset}>🗑️ Start Over</button>
            </div>
          </div>
        )}
      </main>

      <footer className="footer">
        <p>Powered by ComfyUI + InfiniteTalk</p>
      </footer>
    </div>
  )
}

export default App
