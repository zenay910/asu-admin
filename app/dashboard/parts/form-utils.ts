import type { Part } from '@/lib/types/inventory'
import type { PartFormValues } from './types'

export function partToFormValues(part: Part): PartFormValues {
  return {
    part_number: part.part_number ?? '',
    name: part.name,
    description: part.description ?? '',
    brand: part.brand ?? '',
    category: part.category ?? '',
    location: part.location ?? '',
    quantity_on_hand: String(part.quantity_on_hand),
    reorder_threshold:
      part.reorder_threshold != null ? String(part.reorder_threshold) : '',
    unit_cost: part.unit_cost != null ? String(part.unit_cost) : '',
    unit_price: part.unit_price != null ? String(part.unit_price) : '',
    status: part.status,
    observed_marking: part.observed_marking ?? '',
    replacement_part_number: part.replacement_part_number ?? '',
    source_appliance_id: part.source_appliance_id ?? '',
    source_model_number: part.source_model_number ?? '',
    identification: part.identification ? JSON.stringify(part.identification) : '',
    record_compatibility: 'false',
    supplier_links: JSON.stringify(part.supplier_links ?? []),
  }
}
