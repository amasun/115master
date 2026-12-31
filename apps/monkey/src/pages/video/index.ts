import { GM_cookie } from '$'
import { Share } from '@115master/drive115'

export function setVideoCookie(cookieDetail: Parameters<typeof GM_cookie.set>[0] & {
  sameSite: 'no_restriction'
}) {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe')
    iframe.src = `${Share.CONSTANT.URL_115.DL}/video/token`
    iframe.style.display = 'none'

    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let removeListener = () => {}

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      removeListener()
      iframe.remove()
    }

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== Share.CONSTANT.URL_115.DL || !event.data || typeof event.data !== 'object') {
        return
      }

      if (event.data.event === 'ready') {
        iframe.contentWindow?.postMessage(
          {
            event: 'set-cookies',
            data: cookieDetail,
          },
          Share.CONSTANT.URL_115.DL,
        )
      }
      else if (event.data.event === 'set-cookies-callback') {
        if (settled) {
          return
        }
        settled = true
        cleanup()
        if (event.data.data) {
          reject(event.data.data)
        }
        else {
          resolve('success')
        }
      }
    }

    timer = setTimeout(() => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      reject(new Error('setVideoCookie timeout'))
    }, 15000)

    removeListener = () => window.removeEventListener('message', handleMessage)
    window.addEventListener('message', handleMessage)
    document.body.appendChild(iframe)
  })
}

export function videoTokenPage() {
  window.parent.postMessage(
    {
      event: 'ready',
    },
    Share.CONSTANT.URL_115.NORMAL,
  )
  window.addEventListener('message', (event) => {
    if (
      event.origin === Share.CONSTANT.URL_115.NORMAL
      && event.data
      && typeof event.data === 'object'
      && event.data.event === 'set-cookies'
    ) {
      GM_cookie.set(event.data.data, (error) => {
        window.parent.postMessage(
          {
            event: 'set-cookies-callback',
            data: error,
          },
          Share.CONSTANT.URL_115.NORMAL,
        )
      })
    }
  })
}
