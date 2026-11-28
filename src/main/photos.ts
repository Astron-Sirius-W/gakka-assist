import { nativeImage } from 'electron'
import { readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { rosterDetails } from '../shared/model'
import type { Data, RosterTarget } from '../shared/model'
import type { PhotoMap } from '../shared/io-types'
import { assignPhotos, PHOTO_EXTENSION } from '../shared/photo-matching'

export function requireLocal(path: string) {
  if (typeof path !== 'string' || !isAbsolute(path) || /^[/\\]{2}/.test(path) || path.includes('\0')) {
    throw new Error('ローカルファイルを選択してください。')
  }
  return resolve(path)
}
export async function localRealPath(path: string) { return requireLocal(await realpath(requireLocal(path))) }

export async function readPortrait(file: string, parent?: string) {
  if (!PHOTO_EXTENSION.test(file)) return undefined
  try {
    const path = await localRealPath(file)
    if (parent && dirname(path) !== parent) return undefined
    const info = await stat(path)
    if (!info.isFile() || info.size > 20 * 1024 * 1024) return undefined
    const image = nativeImage.createFromPath(path)
    const { width, height } = image.getSize()
    if (image.isEmpty() || !width || !height) return undefined
    const units = Math.floor(Math.min(width / 3, height / 4))
    if (!units) return undefined
    const w = units * 3; const h = units * 4
    const photo = image.crop({ x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), width: w, height: h })
      .resize({ width: 168, height: 224, quality: 'best' })
    return 'data:image/jpeg;base64,' + photo.toJPEG(85).toString('base64')
  } catch { return undefined }
}

export async function photoMap(data: Data, target: RosterTarget): Promise<PhotoMap> {
  const { photoDir: folder, students } = rosterDetails(data, target)
  let directory: string | undefined
  let names: string[] = []
  if (folder) {
    try {
      directory = await localRealPath(folder)
      names = (await readdir(directory, { withFileTypes: true })).filter(e => e.isFile()).map(e => e.name)
    } catch { directory = undefined }
  }
  const reserved = new Set<string>()
  const manual = new Map<string, string>()
  for (const student of students) {
    if (!student.photoPath) continue
    const path = await localRealPath(student.photoPath).catch(() => undefined)
    if (!path) continue
    manual.set(student.id, path)
    if (directory === dirname(path)) reserved.add(basename(path))
  }
  const matched = assignPhotos(names, students, reserved)
  const result: PhotoMap = {}
  for (const student of students) {
    const path = manual.get(student.id)
    const name = matched.get(student.id)
    const src = path ? await readPortrait(path) : directory && name ? await readPortrait(join(directory, name), directory) : undefined
    if (src) result[student.id] = src
  }
  return result
}
