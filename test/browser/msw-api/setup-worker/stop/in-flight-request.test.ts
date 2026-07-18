import type { SetupWorkerApi } from '../../../../../src/browser'
import { test, expect } from '../../../playwright.extend'

declare namespace window {
  export const msw: {
    worker: SetupWorkerApi
  }
}

test.beforeEach(() => {
  test.setTimeout(5000)
})

const REQUEST_COUNT = 20

test('handles an in-flight request performed before the worker was stopped', async ({
  loadExample,
  page,
}) => {
  await loadExample(new URL('./in-flight-request.mocks.ts', import.meta.url))

  const dataPromise = page.evaluate(async (requestCount) => {
    const allRequestsStarted = new Promise<void>((resolve) => {
      let requestStartCount = 0

      window.msw.worker.events.on('request:start', () => {
        requestStartCount++

        if (requestStartCount === requestCount) {
          resolve()
        }
      })
    })
    const responsePromises = Array.from(
      { length: requestCount },
      (_, index) => {
        return fetch(`/resource?id=${index}`).then((response) =>
          response.text(),
        )
      },
    )

    await allRequestsStarted
    window.msw.worker.stop()

    return Promise.all(responsePromises)
  }, REQUEST_COUNT)

  await expect(dataPromise).resolves.toEqual(
    Array.from({ length: REQUEST_COUNT }, () => 'hello world'),
  )
})

test('bypasses requests made after the worker was stopped', async ({
  loadExample,
  page,
}) => {
  const { compilation } = await loadExample(
    new URL('./in-flight-request.mocks.ts', import.meta.url),
    {
      beforeNavigation(compilation) {
        compilation.use((router) => {
          router.get('/resource', (_req, res) => {
            res.send('original response')
          })
        })
      },
    },
  )

  const resourceUrl = new URL('./resource', compilation.previewUrl)

  const dataPromise = page.evaluate(
    async ({ requestCount, resourceUrl }) => {
      window.msw.worker.stop()

      return Promise.all(
        Array.from({ length: requestCount }, (_, index) => {
          const url = new URL(resourceUrl)
          url.searchParams.set('id', index.toString())

          return fetch(url).then((response) => response.text())
        }),
      )
    },
    { requestCount: REQUEST_COUNT, resourceUrl: resourceUrl.href },
  )

  await expect(dataPromise).resolves.toEqual(
    Array.from({ length: REQUEST_COUNT }, () => 'original response'),
  )
})
