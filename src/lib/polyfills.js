// PDF.js's compatibility build fills in most newer features itself, but not this one,
// which Safari only has since 17.4 and Chrome since 119.
Promise.withResolvers ??= function withResolvers() {
  let resolve
  let reject
  const promise = new this((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
