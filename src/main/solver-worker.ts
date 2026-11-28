import { parentPort, workerData } from 'node:worker_threads'
import { solve } from '../shared/solver'
import type { SearchRequest } from '../shared/solver'
import { autoSchedule } from '../shared/batch-schedule'
import type { BatchMode } from '../shared/batch-schedule'

const request = workerData as SearchRequest & { mode?: BatchMode; resetRooms?: boolean }
parentPort?.postMessage(request.mode ? autoSchedule(request.data, request.term, request.mode, request.resetRooms) : solve(request))
