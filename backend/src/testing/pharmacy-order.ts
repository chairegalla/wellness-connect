import { randomUUID } from 'node:crypto';
import type { MockPharmacyAdapter } from '../integrations/mock/mock-pharmacy.adapter.js';
import { PharmacyPort, type PharmacyOrder } from '../integrations/ports/pharmacy.port.js';
import type { PharmacyOrderStatus } from '../generated/prisma/client.js';
import type { TestApi } from './test-api.js';

/**
 * An order of one pack of paracetamol that was paid, here and at the mock pharmacy. Returns its ID.
 * It costs Rs 32, but its payment is up to the test.
 */
export async function addPharmacyOrder(
  api: TestApi,
  profileId: string,
  status: PharmacyOrder['status'] = 'placed',
): Promise<string> {
  const pharmacy = api.app.get<MockPharmacyAdapter>(PharmacyPort);
  const id = randomUUID();
  const { hisPatientId } = await api.prisma.profile.findUniqueOrThrow({ where: { id: profileId } });
  const { orderId: hisOrderId } = await pharmacy.placeOrder({
    reference: id,
    patientId: hisPatientId,
    branchId: 'BR-AMP',
    items: [{ medicineId: 'MED-001', quantity: 1 }],
    fulfilment: 'pickup',
    prescriptionIds: [],
    prescriptionFiles: [],
  });
  if (status !== 'placed') pharmacy.simulateStatus(hisOrderId, status);
  await api.prisma.pharmacyOrder.create({
    data: {
      id,
      profileId,
      branchId: 'BR-AMP',
      fulfilment: 'PICKUP',
      status: status.toUpperCase().replaceAll('-', '_') as PharmacyOrderStatus,
      hisOrderId,
      sentAt: new Date(),
      placedAt: new Date(),
      items: {
        create: {
          medicineId: 'MED-001',
          position: 0,
          name: 'Paracetamol 650 mg Tablet',
          genericName: 'Paracetamol',
          form: 'tablet',
          strength: '650 mg',
          packSize: '15 tablets',
          quantity: 1,
          unitPricePaise: 3_200,
          prescriptionRequired: false,
        },
      },
    },
  });
  return id;
}
