/** Images bundled by Metro resolve to an asset number for <Image source>. */
declare module '*.png' {
  const asset: number;
  export default asset;
}
declare module '*.jpg' {
  const asset: number;
  export default asset;
}
