import { Module } from '@nestjs/common';
import { PublicInquiriesController, SellerCustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';
import { PublicInquiriesService } from './public-inquiries.service.js';

/** Libreta de clientes del negocio: alta manual y consultas que llegan desde la tienda pública. */
@Module({
  controllers: [SellerCustomersController, PublicInquiriesController],
  providers: [CustomersService, PublicInquiriesService],
})
export class CustomersModule {}
