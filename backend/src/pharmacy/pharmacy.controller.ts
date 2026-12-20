import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { ProfileScoped } from '../auth/profile-access.guard.js';
import { NoStoreInterceptor } from '../config/no-store.interceptor.js';
import { uuidPipe } from '../config/uuid.pipe.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { CurrentViewer, type Viewer } from '../records/record-access.service.js';
import { requiredFiles, UploadInterceptor, type Upload } from '../uploads/upload.js';
import { CartService } from './cart.service.js';
import { CatalogService, MAX_PACKS } from './catalog.service.js';
import { OrdersService } from './orders.service.js';
import { PharmacyDirectoryService } from './pharmacy-directory.service.js';
import { PrescriptionUploadService } from './prescription-upload.service.js';

const code = z.string().min(1).max(100);
/** PostgreSQL writes IDs in lower case, and they are compared as text here. */
const id = z.uuid().toLowerCase();
const pincode = z.string().regex(/^[1-9]\d{5}$/);

const isUnique = (values: string[]) => new Set(values).size === values.length;

const cartFields = {
  branchId: code,
  items: z
    .array(z.strictObject({ medicineId: code, quantity: z.int().min(1).max(MAX_PACKS) }))
    .min(1)
    .max(50)
    .refine((items) => isUnique(items.map(({ medicineId }) => medicineId))),
  fulfilment: z.enum(['pickup', 'delivery']),
};
const cartSchema = z
  .strictObject({ ...cartFields, pincode: pincode.optional() })
  .refine((cart) => cart.fulfilment === 'pickup' || cart.pincode, { path: ['pincode'] });
const orderSchema = z
  .strictObject({
    ...cartFields,
    id,
    pickupOrderId: id.optional(),
    pincode: pincode.optional(),
    deliveryAddress: z.string().trim().min(5).max(500).optional(),
    prescriptionIds: z.array(code).max(5).refine(isUnique).default([]),
    uploadIds: z.array(id).max(5).refine(isUnique).default([]),
  })
  .refine((order) => order.fulfilment === 'pickup' || order.pincode, { path: ['pincode'] })
  .refine((order) => order.fulfilment === 'pickup' || order.deliveryAddress, {
    path: ['deliveryAddress'],
  })
  .refine((order) => order.pickupOrderId !== order.id, { path: ['pickupOrderId'] });

const searchSchema = z.strictObject({ branchId: code, text: z.string().trim().min(2).max(100) });
const branchesQuery = z.object({ pincode: pincode.optional() });
const branchQuery = z.object({ branchId: code });
const uploadSchema = z.strictObject({ id });
const answerSchema = z.strictObject({ approve: z.boolean() });

/** Medicines, and the orders of the patient or family member the request is about. */
@Controller('pharmacy')
@ProfileScoped()
@UseInterceptors(NoStoreInterceptor)
export class PharmacyController {
  constructor(
    private readonly directory: PharmacyDirectoryService,
    private readonly catalog: CatalogService,
    private readonly carts: CartService,
    private readonly uploads: PrescriptionUploadService,
    private readonly orders: OrdersService,
  ) {}

  @Get('branches')
  listBranches(@Query(new ZodBodyPipe(branchesQuery)) query: z.infer<typeof branchesQuery>) {
    return this.directory.list(query.pincode);
  }

  /** A POST, because a medicine is health data and addresses end up in access logs. */
  @Post('medicines/search')
  @HttpCode(HttpStatus.OK)
  search(@Body(new ZodBodyPipe(searchSchema)) body: z.infer<typeof searchSchema>) {
    return this.catalog.search(body.text, body.branchId);
  }

  @Get('prescriptions/:prescriptionId/cart')
  prescriptionCart(
    @CurrentViewer() viewer: Viewer,
    @Param('prescriptionId') prescriptionId: string,
    @Query(new ZodBodyPipe(branchQuery)) { branchId }: z.infer<typeof branchQuery>,
  ) {
    return this.catalog.fromPrescription(viewer, prescriptionId, branchId);
  }

  @Post('quote')
  @HttpCode(HttpStatus.OK)
  async quote(@Body(new ZodBodyPipe(cartSchema)) body: z.infer<typeof cartSchema>) {
    return (await this.carts.price(body)).quote;
  }

  @Post('prescription-uploads')
  @UseInterceptors(UploadInterceptor('file'))
  uploadPrescription(
    @CurrentViewer() viewer: Viewer,
    @Body(new ZodBodyPipe(uploadSchema)) body: z.infer<typeof uploadSchema>,
    @UploadedFiles(requiredFiles('file')) { file }: { file: Upload },
  ) {
    return this.uploads.add(viewer, body.id, file);
  }

  @Get('orders')
  listOrders(@CurrentViewer() viewer: Viewer) {
    return this.orders.list(viewer);
  }

  @Post('orders')
  async placeOrder(
    @CurrentViewer() viewer: Viewer,
    @Body(new ZodBodyPipe(orderSchema)) body: z.infer<typeof orderSchema>,
  ) {
    return { orders: await this.orders.place(viewer, body) };
  }

  @Get('orders/:orderId')
  getOrder(@CurrentViewer() viewer: Viewer, @Param('orderId', uuidPipe) orderId: string) {
    return this.orders.get(viewer, orderId);
  }

  @Post('orders/:orderId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelOrder(@CurrentViewer() viewer: Viewer, @Param('orderId', uuidPipe) orderId: string) {
    return this.orders.cancel(viewer, orderId);
  }

  @Post('orders/:orderId/resume')
  @HttpCode(HttpStatus.OK)
  resumeOrder(@CurrentViewer() viewer: Viewer, @Param('orderId', uuidPipe) orderId: string) {
    return this.orders.resume(viewer, orderId);
  }

  @Post('orders/:orderId/substitutes/:substitutionId')
  @HttpCode(HttpStatus.OK)
  answerSubstitute(
    @CurrentViewer() viewer: Viewer,
    @Param('orderId', uuidPipe) orderId: string,
    @Param('substitutionId', uuidPipe) substitutionId: string,
    @Body(new ZodBodyPipe(answerSchema)) body: z.infer<typeof answerSchema>,
  ) {
    return this.orders.answer(viewer, orderId, substitutionId, body.approve);
  }
}
