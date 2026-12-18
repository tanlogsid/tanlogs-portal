begin read only;
select s.awb, s.client_id, s.client_price, il.invoice_id, i.status inv_status
 from public.shipments s left join public.invoice_lines il on il.awb=s.awb left join public.invoices i on i.id=il.invoice_id
 where s.vendor='Lion Parcel' and s.issue like 'Dibatalkan%' order by 1;
commit;
