import { useMemo } from 'react'
import { toBox, toSample, toUnit, type Sample, type SampleBox, type StorageUnit } from '../domain/samples'
import { useOptionalRecords } from '../storage/StorageProvider'

/**
 * Your freezers, boxes and samples. Retired freezers and boxes are left out;
 * samples are not, because a retired sample still holds its number and the
 * alert area and the lineage pages need to see it. Pages filter with
 * `listSamples`, which drops them.
 */
export function useStorageUnits(): { units: StorageUnit[]; boxes: SampleBox[]; samples: Sample[] } {
  const u = useOptionalRecords('storage_units')
  const b = useOptionalRecords('sample_boxes')
  const s = useOptionalRecords('samples')
  const units = useMemo(() => u.map((x) => toUnit(x.data)).filter((x) => !x.deleted_at), [u])
  const boxes = useMemo(() => b.map((x) => toBox(x.data)).filter((x) => !x.deleted_at), [b])
  const samples = useMemo(() => s.map((x) => toSample(x.data)), [s])
  return { units, boxes, samples }
}
