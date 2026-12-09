
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useMutation, type QueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from "@/features/admin/AdminLayout";
import { ProductModal } from "@/features/admin/ProductModal/ProductModal";
import { OverviewTab } from "@/features/admin/AdminDashboard/components/OverviewTab";
import { ProductsTab } from "@/features/admin/AdminDashboard/components/ProductsTab";
import { DailySalesTab } from "@/features/admin/AdminDashboard/components/DailySalesTab";
import { OrdersTab } from "@/features/admin/AdminDashboard/components/OrdersTab";
import { NewsletterTab } from "@/features/admin/AdminDashboard/components/NewsletterTab";
import { CustomersTab } from "@/features/admin/AdminDashboard/components/CustomersTab";
import { CustomerModal, type CustomerFormData } from "@/features/admin/AdminDashboard/components/CustomerModal";
import { DiscountCodesTab } from "@/features/admin/AdminDashboard/components/DiscountCodesTab";
import { AnalyticsTab } from "@/features/admin/AdminDashboard/components/AnalyticsTab";
import { OrderDetailsModal } from "@/features/admin/AdminDashboard/components/OrderDetailsModal";
import { RestockSizesModal } from "@/features/admin/AdminDashboard/components/RestockSizesModal";
import { useAdminData } from './useAdminData';
import type { AdminTab } from "@/features/admin/AdminLayout";
import { api } from "@/lib/api";
import type { AdminOrderListFilter } from "@/lib/api/orders";
import { getOrderContact } from '@/lib/orderContact';
import { canFulfillOrder } from '@/lib/orderPayment';
import { isStorePickup } from '@/lib/orderFulfillment';
import { useCartStore } from "@/store/useCartStore";
import { getProductPath } from '@/lib/productSlug';
import type { Product, Order, Customer } from "@/types";

const ADMIN_TABS: readonly AdminTab[] = [
  'dashboard',
  'products',
  'daily-sales',
  'orders',
  'customers',
  'newsletter',
  'discounts',
  'analytics',
];

function parseAdminTab(value: string | null): AdminTab {
  return ADMIN_TABS.includes(value as AdminTab) ? (value as AdminTab) : 'dashboard';
}

function refreshProductCaches(queryClient: QueryClient, product: Product) {
  queryClient.setQueryData(['product', product.product_id], product);
  if (product.slug) {
    queryClient.setQueryData(['product', product.slug], product);
  }
  queryClient.invalidateQueries({ queryKey: ['products'] });
  queryClient.invalidateQueries({ queryKey: ['admin-products'] });
  queryClient.invalidateQueries({ queryKey: ['new-arrivals'] });
  queryClient.invalidateQueries({ queryKey: ['products-all-chat'] });
  queryClient.invalidateQueries({ queryKey: ['product', product.product_id] });
  queryClient.invalidateQueries({ queryKey: ['product-siblings'] });
  queryClient.invalidateQueries({ queryKey: ['admin-store-stock-search'] });
  queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
  queryClient.invalidateQueries({ queryKey: ['stock-movements-latest'] });
}

export const AdminDashboard: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseAdminTab(searchParams.get('tab'));
  const setActiveTab = useCallback((tab: AdminTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === 'dashboard') {
          next.delete('tab');
        } else {
          next.set('tab', tab);
        }
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [showOrderDetails, setShowOrderDetails] = useState(false);
  const [trackingInfo, setTrackingInfo] = useState({ number: '', carrier: 'NACEX' });
  const [autoloadLabel, setAutoloadLabel] = useState(false);
  
  // Pagination and Selection
  const [productPage, setProductPage] = useState(1);
  const [orderPage, setOrderPage] = useState(1);
  const [orderListFilter, setOrderListFilter] = useState<AdminOrderListFilter>('all');
  const [customerPage, setCustomerPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<boolean | undefined>(undefined);
  const [isNewFilter, setIsNewFilter] = useState<boolean | undefined>(undefined);
  const [soldOutFilter, setSoldOutFilter] = useState<boolean | undefined>(undefined);
  const [categoryFilter, setCategoryFilter] = useState<number | undefined>(undefined);
  const [subcategoryFilter, setSubcategoryFilter] = useState<number | undefined>(undefined);
  const [onOfferFilter, setOnOfferFilter] = useState<boolean | undefined>(undefined);
  const [labelFilter, setLabelFilter] = useState<number[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showRestockModal, setShowRestockModal] = useState(false);
  const [isRestocking, setIsRestocking] = useState(false);
  const pageSize = 10;

  // Reset page when filters or search change
  useEffect(() => {
    setProductPage(1);
  }, [
    productSearch,
    statusFilter,
    isNewFilter,
    soldOutFilter,
    categoryFilter,
    subcategoryFilter,
    onOfferFilter,
    labelFilter,
  ]);

  useEffect(() => {
    setOrderPage(1);
  }, [orderListFilter]);

  // Vista general muestra todos los pedidos (incluidos pagos pendientes)
  useEffect(() => {
    if (activeTab !== 'orders' && orderListFilter !== 'all') {
      setOrderListFilter('all');
    }
  }, [activeTab, orderListFilter]);

  // Newsletter state
  const [newsletterSubject, setNewsletterSubject] = useState('');
  const [newsletterContent, setNewsletterContent] = useState('');
  const [isSendingNewsletter, setIsSendingNewsletter] = useState(false);
  const [sendingProgress, setSendingProgress] = useState({ current: 0, total: 0 });

  const {
    products,
    totalProducts,
    loadingProducts,
    customers,
    totalCustomers,
    orders,
    subscriptions,
    queryClient
  } = useAdminData(
    productPage,
    orderPage,
    customerPage,
    pageSize,
    productSearch,
    statusFilter,
    isNewFilter,
    customerSearch,
    soldOutFilter,
    categoryFilter,
    subcategoryFilter,
    onOfferFilter,
    labelFilter,
    orderListFilter
  );

  const openModal = useCartStore((state) => state.openModal);
  const closeModal = useCartStore((state) => state.closeModal);
  const deepLinkOrderId = searchParams.get('order')?.trim() || null;
  const lastAutoOpenedOrderId = useRef<string | null>(null);

  useEffect(() => {
    if (!deepLinkOrderId) {
      lastAutoOpenedOrderId.current = null;
      return;
    }
    if (lastAutoOpenedOrderId.current === deepLinkOrderId) return;

    const fromLoaded = orders?.find((o) => o.order_id === deepLinkOrderId);
    if (fromLoaded) {
      lastAutoOpenedOrderId.current = deepLinkOrderId;
      setAutoloadLabel(false);
      setSelectedOrder(fromLoaded);
      setTrackingInfo({
        number: fromLoaded.tracking_number || '',
        carrier: fromLoaded.carrier || 'NACEX',
      });
      setShowOrderDetails(true);
      return;
    }

    let cancelled = false;
    api.orders
      .getById(deepLinkOrderId)
      .then((fetched) => {
        if (cancelled || !fetched) return;
        lastAutoOpenedOrderId.current = deepLinkOrderId;
        setAutoloadLabel(false);
        setSelectedOrder(fetched);
        setTrackingInfo({
          number: fetched.tracking_number || '',
          carrier: fetched.carrier || 'NACEX',
        });
        setShowOrderDetails(true);
      })
      .catch((err) => {
        console.error('Error cargando pedido desde enlace directo:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [deepLinkOrderId, orders]);

  const saveCustomerMutation = useMutation({
    mutationFn: (data: CustomerFormData) => {
      if (editingCustomer) return api.customers.update(editingCustomer.customer_id, data);
      return api.customers.create(data);
    },
    onSuccess: () => {
      const wasEdit = !!editingCustomer;
      queryClient.invalidateQueries({ queryKey: ['admin-customers'] });
      setIsCustomerModalOpen(false);
      setEditingCustomer(null);
      openModal({
        title: 'Éxito',
        message: wasEdit ? 'Cliente actualizado correctamente.' : 'Cliente creado correctamente.',
        type: 'info',
      });
    },
    onError: (err: Error) => {
      openModal({
        title: 'Error',
        message: err.message || 'No se pudo guardar el cliente.',
        type: 'warning',
      });
    },
  });

  const deleteCustomerMutation = useMutation({
    mutationFn: (id: string) => api.customers.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-customers'] });
      setIsCustomerModalOpen(false);
      setEditingCustomer(null);
      openModal({
        title: 'Éxito',
        message: 'Cliente eliminado correctamente.',
        type: 'info',
      });
    },
    onError: (err: Error) => {
      openModal({
        title: 'Error',
        message: err.message || 'No se pudo eliminar el cliente.',
        type: 'warning',
      });
    },
  });

  const confirmDeleteCustomer = (customer: Customer) => {
    const fullName = `${customer.name} ${customer.surname || ''}`.trim();
    openModal({
      title: 'Eliminar Cliente',
      message: `¿Borrar a "${fullName}"? Se desvincularán sus pedidos y se eliminarán direcciones, favoritos y métodos de pago asociados.`,
      type: 'confirm',
      onConfirm: () => deleteCustomerMutation.mutate(customer.customer_id),
    });
  };

  const deleteOrdersMutation = useMutation({
    mutationFn: (orderIds: string[]) => api.orders.deleteMany(orderIds),
    onSuccess: (deletedCount, deletedIds) => {
      const deletedSet = new Set(deletedIds);
      setSelectedOrderIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      if (selectedOrder && deletedSet.has(selectedOrder.order_id)) {
        setShowOrderDetails(false);
        setSelectedOrder(null);
      }

      const remainingOnPage = (orders || []).filter((o) => !deletedSet.has(o.order_id)).length;
      if (remainingOnPage === 0 && orderPage > 1) {
        setOrderPage((p) => Math.max(1, p - 1));
      }

      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });

      openModal({
        title: 'Éxito',
        message:
          deletedCount === 1
            ? 'Pedido eliminado correctamente.'
            : `${deletedCount} pedidos eliminados correctamente.`,
        type: 'info',
      });
    },
    onError: (err: Error) => {
      openModal({
        title: 'Error',
        message: err.message || 'No se pudo eliminar el pedido.',
        type: 'warning',
      });
    },
  });

  const confirmDeleteOrder = (order: Order) => {
    const shortId = order.order_id.split('-')[0].toUpperCase();
    const contactName = getOrderContact(order).name?.trim();
    openModal({
      title: '¿Eliminar pedido por completo?',
      message: `Vas a eliminar por completo el pedido #${shortId}${contactName ? ` de ${contactName}` : ''} (${order.total_amount.toFixed(2)}€).\n\nSe borrará definitivamente de la base de datos y dejará de aparecer en el panel y en el historial del cliente. Esta acción no se puede deshacer.`,
      type: 'confirm',
      actionLabel: 'Sí, eliminar por completo',
      onConfirm: () => deleteOrdersMutation.mutate([order.order_id]),
    });
  };

  const handleBulkDeleteOrders = () => {
    if (selectedOrderIds.length === 0) return;
    const count = selectedOrderIds.length;
    const idsToDelete = [...selectedOrderIds];
    const shortIds = idsToDelete.slice(0, 5).map((id) => `#${id.split('-')[0].toUpperCase()}`);
    const idsSummary =
      idsToDelete.length > 5
        ? `${shortIds.join(', ')} y ${idsToDelete.length - 5} más`
        : shortIds.join(', ');

    openModal({
      title:
        count === 1
          ? '¿Eliminar pedido por completo?'
          : '¿Eliminar pedidos por completo?',
      message:
        count === 1
          ? `Vas a eliminar por completo el pedido ${idsSummary}.\n\nSe borrará definitivamente de la base de datos y dejará de aparecer en el panel y en el historial del cliente. Esta acción no se puede deshacer.`
          : `Vas a eliminar por completo ${count} pedidos seleccionados (${idsSummary}).\n\nSe borrarán definitivamente de la base de datos y dejarán de aparecer en el panel y en el historial de los clientes. Esta acción no se puede deshacer.`,
      type: 'confirm',
      actionLabel: count === 1 ? 'Sí, eliminar por completo' : `Sí, eliminar ${count} pedidos`,
      onConfirm: () => deleteOrdersMutation.mutate(idsToDelete),
    });
  };

  // Mutations
  const saveMutation = useMutation({
    mutationFn: (data: Partial<Product>) => {
      if (editingProduct?.product_id) {
        return api.products.update(editingProduct.product_id, data);
      }
      return api.products.create(data as Omit<Product, 'product_id' | 'slug'>);
    },
    onSuccess: (product: Product, variables: Partial<Product>) => {
      refreshProductCaches(queryClient, product);
      setIsModalOpen(false);
      
      const isNew = !editingProduct?.product_id;
      const isPublishedInForm = variables.is_published === true;
      setEditingProduct(null);

      // Only show the "Publish?" prompt if it's NOT already published in the form
      if (!isPublishedInForm) {
        openModal({
          title: isNew ? '¡Producto Creado!' : '¡Cambios Guardados!',
          message: isNew 
            ? `El producto "${product.name}" se ha creado como borrador. ¿Quieres publicarlo ahora para que sea visible?`
            : `El producto "${product.name}" sigue en modo borrador (oculto). ¿Quieres publicarlo ya?`,
          type: 'product_created',
          actionLabel: 'Publicar y Ver',
          onAction: async () => {
            const published = await api.products.update(product.product_id, {
              is_published: true,
            });
            refreshProductCaches(queryClient, published);
            window.open(getProductPath(published), '_blank');
          },
          secondaryActionLabel: 'Dejar en Borrador',
          onSecondaryAction: async () => {
            queryClient.invalidateQueries({ queryKey: ['admin-products'] });
          }
        });
      } else {
        openModal({
          title: isNew ? '¡Producto Publicado!' : '¡Producto Actualizado!',
          message: isNew
            ? `El producto "${product.name}" ya está disponible en la tienda.`
            : `Los cambios en "${product.name}" se han guardado correctamente.`,
          type: 'success',
          actionLabel: 'Ver el producto',
          onAction: () => {
            window.open(getProductPath(product), '_blank');
          }
        });
      }
    },
    onError: (error: Error) => {
      const msg = error.message || '';
      const friendly = msg.includes('combinación de talla y color')
        ? 'No se pudieron guardar las tallas o colores. Revisa que no haya duplicados e inténtalo de nuevo.'
        : msg.replace(/^\[[^\]]+\]\s*/, '') || 'No se pudo guardar el producto. Inténtalo de nuevo.';
      openModal({
        title: 'Error al guardar',
        message: friendly,
        type: 'error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (product: Product) => {
      const urls = [
        ...(product.images || []),
        ...(product.image_originals || []).filter(
          (url): url is string => typeof url === 'string' && !!url.trim()
        ),
      ];
      const unique = [...new Set(urls.map((u) => u.trim().split('?')[0]))];
      if (unique.length) {
        await Promise.allSettled(unique.map((url) => api.storage.delete(url)));
      }
      return api.products.delete(product.product_id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['products-all-chat'] });
      openModal({ title: 'Éxito', message: 'Producto eliminado correctamente.', type: 'info' });
    }
  });

  const togglePublishMutation = useMutation({
    mutationFn: (product: Product) => api.products.update(product.product_id, { is_published: !product.is_published }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['products-all-chat'] });
    }
  });

  // Handlers
  const handleBulkStatusChange = async (is_published: boolean) => {
    if (selectedIds.length === 0) return;
    try {
      await Promise.all(selectedIds.map(id => api.products.update(id, { is_published })));
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['products-all-chat'] });
      setSelectedIds([]);
      openModal({ title: 'Éxito', message: 'Estado actualizado correctamente.', type: 'info' });
    } catch (err) {
      openModal({ title: 'Error', message: 'Error al actualizar el estado.', type: 'warning' });
    }
  };

  const invalidateShopProductCaches = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-products'] });
    queryClient.invalidateQueries({ queryKey: ['products'] });
    queryClient.invalidateQueries({ queryKey: ['product'] });
    queryClient.invalidateQueries({ queryKey: ['search-products'] });
    queryClient.invalidateQueries({ queryKey: ['products-all-chat'] });
  };

  const handleBulkMarkSoldOut = async () => {
    if (selectedIds.length === 0) return;
    openModal({
      title: 'Marcar como agotado',
      message: `¿Marcar ${selectedIds.length} producto${selectedIds.length === 1 ? '' : 's'} como agotado? En la web aparecerán con cartel Agotado y no se podrán comprar. El stock numérico se conserva.`,
      type: 'confirm',
      onConfirm: async () => {
        try {
          await Promise.all(
            selectedIds.map((id) => api.products.setSoldOut(id, true))
          );
          invalidateShopProductCaches();
          setSelectedIds([]);
          openModal({
            title: 'Agotados',
            message: 'Los productos se muestran como agotados en la tienda.',
            type: 'info',
          });
        } catch {
          openModal({
            title: 'Error',
            message: 'No se pudo marcar como agotado. ¿Aplicaste la migración products_is_sold_out.sql en la base Postgres?',
            type: 'warning',
          });
        }
      },
    });
  };

  const handleBulkMarkInStock = () => {
    if (selectedIds.length === 0) return;
    setShowRestockModal(true);
  };

  const handleRestockConfirm = async (sizes: string[]) => {
    if (selectedIds.length === 0) return;
    setIsRestocking(true);
    try {
      await Promise.all(
        selectedIds.map((id) => api.products.restockWithSizes(id, sizes, 3))
      );
      invalidateShopProductCaches();
      setSelectedIds([]);
      setShowRestockModal(false);
      openModal({
        title: 'En stock',
        message:
          'Productos repuestos: 3 unidades por cada talla/color seleccionado.',
        type: 'info',
      });
    } catch (err) {
      openModal({
        title: 'Error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo reponer el stock. Inténtalo de nuevo.',
        type: 'warning',
      });
    } finally {
      setIsRestocking(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    openModal({
      title: 'Eliminar Selección',
      message: `¿Estás seguro de que quieres eliminar ${selectedIds.length} productos?`,
      type: 'confirm',
      onConfirm: async () => {
        const productsToDelete = products?.filter(p => selectedIds.includes(p.product_id)) || [];
        await Promise.all(productsToDelete.map(async (p) => {
          const urls = [
            ...(p.images || []),
            ...(p.image_originals || []).filter(
              (url): url is string => typeof url === 'string' && !!url.trim()
            ),
          ];
          const unique = [...new Set(urls.map((u) => u.trim().split('?')[0]))];
          if (unique.length) {
            await Promise.allSettled(unique.map((url) => api.storage.delete(url)));
          }
          return api.products.delete(p.product_id);
        }));
        queryClient.invalidateQueries({ queryKey: ['admin-products'] });
        queryClient.invalidateQueries({ queryKey: ['products-all-chat'] });
        setSelectedIds([]);
        openModal({ title: 'Éxito', message: 'Productos eliminados.', type: 'info' });
      }
    });
  };

  const handleViewLabel = (order: Order) => {
    const tracking = order.tracking_number?.trim();
    if (!tracking) return;

    setAutoloadLabel(true);
    setSelectedOrder(order);
    setTrackingInfo({ number: tracking, carrier: order.carrier || 'NACEX' });
    setShowOrderDetails(true);
  };

  const handleGenerateLabel = async (orderId: string) => {
    const order = orders?.find(o => o.order_id === orderId);
    if (order && !canFulfillOrder(order)) {
      openModal({
        title: 'Pago pendiente',
        message:
          'Este pedido aún no está pagado. El envío y la etiqueta Nacex solo están disponibles cuando Redsys confirme el pago.',
        type: 'warning',
      });
      return;
    }

    try {
      // Buscamos los detalles del pedido para pasarlos a la API de Nacex
      const contact = order ? getOrderContact(order) : null;
      const isNacexShopOrder = Boolean(order?.carrier?.toLowerCase().includes('nacex point'));
      const preservedCarrier = isNacexShopOrder && order?.carrier ? order.carrier : 'NACEX';
      const orderDetails = order ? {
        nombre: contact?.name || 'Cliente',
        direccion: order.shipping_street,
        poblacion: order.shipping_city,
        cp: order.shipping_zip,
        telefono: contact?.phone,
        email: contact?.email || order.customer_email,
        carrier: order.carrier,
        orderId: order.order_id,
        isTest: order.payment_method === 'TEST_MODE',
        isNacexShop: isNacexShopOrder, // Detectar si es envío a punto
        payment_method: order.payment_method
      } : {};

      const res = await api.shipping.createNacexExpedition(orderId, orderDetails);

      // La API /api/nacex guarda el tracking con service role; refrescamos también en cliente
      let updatedOrder: typeof order | undefined;
      try {
        updatedOrder = await api.orders.update(orderId, {
          tracking_number: res.trackingNumber,
          carrier: preservedCarrier,
          order_status: 'Shipped',
          shipped_date: new Date().toISOString(),
        });
      } catch (updateErr) {
        console.warn('Update cliente de pedido falló (tracking ya guardado en servidor):', updateErr);
      }

      const orderWithTracking = {
        ...(updatedOrder || order)!,
        tracking_number: res.trackingNumber,
        carrier: preservedCarrier,
        order_status: 'Shipped' as const,
        shipped_date: new Date().toISOString(),
      };

      setSelectedOrder(orderWithTracking);
      setTrackingInfo({ number: res.trackingNumber, carrier: preservedCarrier });

      // Enviar notificación por email al cliente de forma automática (registrado o invitado)
      const recipientEmail = contact?.email || order?.customer_email || order?.customer?.email;
      if (order && recipientEmail) {
        try {
          await api.mail.sendStatusUpdate(
            {
              ...orderWithTracking,
              customer: order.customer || (contact?.name ? { name: contact.name, email: recipientEmail } as any : undefined),
            },
            recipientEmail,
            'Shipped'
          );
        } catch (emailErr) {
          console.error('Error al enviar email de notificación de envío:', emailErr);
        }
      }

      openModal({
        title: 'Expedición NACEX',
        message: `Expedición generada y pedido actualizado: ${res.trackingNumber}`,
        type: 'success',
        actionLabel: 'Ver Etiqueta',
        onAction: () => {
          closeModal();
          if (res.trackingNumber) {
            handleViewLabel(orderWithTracking);
          } else {
            alert('URL de etiqueta no disponible en este momento.');
          }
        }
      });

      // Refrescar los datos del admin para ver los cambios
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      
    } catch (err) {
      console.error('Error generando etiqueta:', err);
      openModal({ 
        title: 'Error de Nacex', 
        message: err instanceof Error ? err.message : 'No se pudo generar la etiqueta. Revisa las credenciales o los datos del cliente.', 
        type: 'warning' 
      });
    }
  };

  const handleMarkPickedUp = (order: Order) => {
    if (!isStorePickup(order) || order.order_status === 'Delivered') return;

    if (!canFulfillOrder(order)) {
      openModal({
        title: 'Pago pendiente',
        message: 'Solo se puede marcar la recogida cuando Redsys haya confirmado el pago.',
        type: 'warning',
      });
      return;
    }

    const shortId = order.order_id.split('-')[0].toUpperCase();
    const contactName = getOrderContact(order).name?.trim();
    openModal({
      title: 'Confirmar recogida',
      message: `¿El cliente${contactName ? ` ${contactName}` : ''} ya ha recogido el pedido #${shortId} en tienda?`,
      type: 'action',
      onAction: async () => {
        try {
          const deliveryDate = new Date().toISOString();
          const updatedOrder = await api.orders.update(order.order_id, {
            order_status: 'Delivered',
            delivery_date: deliveryDate,
          });
          const merged: Order = {
            ...order,
            ...updatedOrder,
            order_status: 'Delivered',
            delivery_date: updatedOrder?.delivery_date || deliveryDate,
          };
          setSelectedOrder((current) =>
            current?.order_id === order.order_id ? merged : current
          );
          queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
          queryClient.invalidateQueries({ queryKey: ['orders'] });

          const recipient = getOrderContact(merged).email || merged.customer_email;
          if (recipient) {
            try {
              await api.mail.sendStatusUpdate(merged, recipient, 'Delivered');
            } catch (emailErr) {
              console.error('Error al avisar de la recogida:', emailErr);
            }
          }

          openModal({
            title: 'Pedido recogido',
            message: `El pedido #${shortId} queda marcado como recogido en tienda.`,
            type: 'info',
          });
        } catch (err) {
          openModal({
            title: 'Error',
            message: err instanceof Error ? err.message : 'No se pudo marcar la recogida.',
            type: 'warning',
          });
        }
      },
    });
  };

  const handleSaveTracking = async (orderId: string, number: string, carrier: string) => {
    try {
      const updatedOrder = await api.orders.update(orderId, {
        tracking_number: number,
        carrier: carrier,
        order_status: 'Shipped',
        shipped_date: new Date().toISOString()
      });

      setSelectedOrder(updatedOrder);
      setTrackingInfo({ number, carrier });

      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });

      openModal({
        title: 'Estado Actualizado',
        message: `Número de seguimiento (${carrier}: ${number}) guardado con éxito.`,
        type: 'info',
        actionLabel: 'Aceptar'
      });
    } catch (err) {
      console.error('Error al guardar seguimiento:', err);
      openModal({
        title: 'Error',
        message: 'No se pudo actualizar el estado de seguimiento del pedido.',
        type: 'warning'
      });
    }
  };

  const handleSendNewsletter = async () => {
    const activeSubs = subscriptions?.filter(s => s.status === 'active') || [];
    if (activeSubs.length === 0) return;

    openModal({
      title: 'Confirmar Envío',
      message: `¿Enviar a ${activeSubs.length} suscriptores?`,
      type: 'action',
      onAction: async () => {
        setIsSendingNewsletter(true);
        setSendingProgress({ current: 0, total: activeSubs.length });
        for (const sub of activeSubs) {
          try {
            await api.mail.sendNewsletter(sub.email, newsletterSubject, newsletterContent, window.location.origin);
          } catch (err) {
            console.error(err);
          }
          setSendingProgress(prev => ({ ...prev, current: prev.current + 1 }));
        }
        setIsSendingNewsletter(false);
        openModal({ title: 'Éxito', message: 'Newsletter enviada.', type: 'info' });
        setNewsletterContent('');
        setNewsletterSubject('');
      }
    });
  };

  return (
    <AdminLayout activeTab={activeTab} onTabChange={setActiveTab}>
      <div className="animate-fade-in">
        {activeTab === 'dashboard' && (
          <OverviewTab 
            orders={orders} 
            products={products} 
            onViewAllOrders={() => setActiveTab('orders')} 
            onOrderClick={(order) => { 
              setSelectedOrder(order); 
              setTrackingInfo({ number: order.tracking_number || '', carrier: order.carrier || 'NACEX' });
              setShowOrderDetails(true); 
            }}
            onEditProduct={(product) => { setEditingProduct(product); setIsModalOpen(true); }}
          />
        )}
        
        {activeTab === 'products' && (
          <ProductsTab 
            products={products}
            totalProducts={totalProducts}
            isLoading={loadingProducts}
            selectedIds={selectedIds}
            productPage={productPage}
            pageSize={pageSize}
            searchTerm={productSearch}
            onSearchChange={setProductSearch}
            onPageChange={setProductPage}
            statusFilter={statusFilter}
            isNewFilter={isNewFilter}
            soldOutFilter={soldOutFilter}
            categoryFilter={categoryFilter}
            subcategoryFilter={subcategoryFilter}
            onOfferFilter={onOfferFilter}
            labelFilter={labelFilter}
            onStatusFilterChange={setStatusFilter}
            onIsNewFilterChange={setIsNewFilter}
            onSoldOutFilterChange={setSoldOutFilter}
            onCategoryFilterChange={(categoryId) => {
              setCategoryFilter(categoryId);
              setSubcategoryFilter(undefined);
            }}
            onSubcategoryFilterChange={(subcategoryId, categoryId) => {
              setSubcategoryFilter(subcategoryId);
              setCategoryFilter(categoryId);
            }}
            onOnOfferFilterChange={setOnOfferFilter}
            onLabelFilterChange={setLabelFilter}
            onToggleSelectAll={() => setSelectedIds(selectedIds.length === products?.length ? [] : products?.map(p => p.product_id) || [])}
            onToggleSelect={(id) => setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
            onBulkStatusChange={handleBulkStatusChange}
            onBulkMarkSoldOut={handleBulkMarkSoldOut}
            onBulkMarkInStock={handleBulkMarkInStock}
            onBulkDelete={handleBulkDelete}
            onTogglePublish={(p) => togglePublishMutation.mutate(p)}
            onEdit={(p) => { setEditingProduct(p); setIsModalOpen(true); }}
            onDelete={(p) => {
              openModal({
                title: 'Eliminar Producto',
                message: `¿Borrar "${p.name}"?`,
                type: 'confirm',
                onConfirm: () => deleteMutation.mutate(p)
              });
            }}
            onCreate={() => { setEditingProduct(null); setIsModalOpen(true); }}
          />
        )}

        {activeTab === 'daily-sales' && (
          <DailySalesTab
            onEditProduct={(product) => {
              setEditingProduct(product);
              setIsModalOpen(true);
            }}
          />
        )}

        {activeTab === 'orders' && (
          <OrdersTab 
            orders={orders}
            orderPage={orderPage}
            pageSize={pageSize}
            listFilter={orderListFilter}
            selectedIds={selectedOrderIds}
            isDeleting={deleteOrdersMutation.isPending}
            onListFilterChange={(filter) => {
              setSelectedOrderIds([]);
              setOrderListFilter(filter);
            }}
            onPageChange={(page) => {
              setSelectedOrderIds([]);
              setOrderPage(page);
            }}
            onOrderClick={(order) => {
              setAutoloadLabel(false);
              setSelectedOrder(order);
              setTrackingInfo({ number: order.tracking_number || '', carrier: order.carrier || 'NACEX' });
              setShowOrderDetails(true);
            }}
            onGenerateLabel={handleGenerateLabel}
            onMarkPickedUp={handleMarkPickedUp}
            onViewLabel={handleViewLabel}
            onToggleSelectAll={() => {
              const pageIds = orders?.map((o) => o.order_id) || [];
              const allSelected =
                pageIds.length > 0 && pageIds.every((id) => selectedOrderIds.includes(id));
              setSelectedOrderIds(allSelected ? [] : pageIds);
            }}
            onToggleSelect={(id) =>
              setSelectedOrderIds((prev) =>
                prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
              )
            }
            onClearSelection={() => setSelectedOrderIds([])}
            onDeleteOrder={confirmDeleteOrder}
            onBulkDelete={handleBulkDeleteOrders}
          />
        )}

        {activeTab === 'newsletter' && (
          <NewsletterTab 
            subscriptions={subscriptions}
            newsletterSubject={newsletterSubject}
            newsletterContent={newsletterContent}
            isSendingNewsletter={isSendingNewsletter}
            sendingProgress={sendingProgress}
            onSubjectChange={setNewsletterSubject}
            onContentChange={setNewsletterContent}
            onSend={handleSendNewsletter}
          />
        )}

        {activeTab === 'discounts' && <DiscountCodesTab />}

        {activeTab === 'analytics' && <AnalyticsTab />}

        {activeTab === 'customers' && (
          <CustomersTab 
            customers={customers}
            totalCustomers={totalCustomers}
            customerPage={customerPage}
            pageSize={pageSize}
            searchTerm={customerSearch}
            onSearchChange={setCustomerSearch}
            onPageChange={setCustomerPage}
            onCreate={() => {
              setEditingCustomer(null);
              setIsCustomerModalOpen(true);
            }}
            onEdit={(customer) => {
              setEditingCustomer(customer);
              setIsCustomerModalOpen(true);
            }}
            onDelete={confirmDeleteCustomer}
          />
        )}
      </div>

      {isModalOpen && (
        <ProductModal 
          product={editingProduct}
          initialCategoryId={editingProduct?.product_id ? undefined : categoryFilter}
          initialSubcategoryId={
            editingProduct?.product_id ? undefined : subcategoryFilter
          }
          onClose={() => {
            if (saveMutation.isPending) return;
            setIsModalOpen(false);
          }}
          onSave={(data) => saveMutation.mutateAsync(data)}
          isSaving={saveMutation.isPending}
        />
      )}

      {isCustomerModalOpen && (
        <CustomerModal
          customer={editingCustomer}
          onClose={() => {
            if (saveCustomerMutation.isPending || deleteCustomerMutation.isPending) return;
            setIsCustomerModalOpen(false);
            setEditingCustomer(null);
          }}
          onSave={(data) => saveCustomerMutation.mutate(data)}
          onDelete={confirmDeleteCustomer}
          isSaving={saveCustomerMutation.isPending || deleteCustomerMutation.isPending}
        />
      )}

      <RestockSizesModal
        open={showRestockModal}
        productCount={selectedIds.length}
        isSubmitting={isRestocking}
        onClose={() => {
          if (isRestocking) return;
          setShowRestockModal(false);
        }}
        onConfirm={handleRestockConfirm}
      />

      {showOrderDetails && selectedOrder && (
        <OrderDetailsModal 
          order={selectedOrder}
          trackingInfo={trackingInfo}
          onClose={() => {
            if (deleteOrdersMutation.isPending) return;
            setAutoloadLabel(false);
            setShowOrderDetails(false);
            if (searchParams.has('order')) {
              setSearchParams(
                (prev) => {
                  const next = new URLSearchParams(prev);
                  next.delete('order');
                  return next;
                },
                { replace: true }
              );
            }
          }}
          onGenerateLabel={handleGenerateLabel}
          onMarkPickedUp={handleMarkPickedUp}
          autoloadLabel={autoloadLabel}
          onDelete={confirmDeleteOrder}
          isDeleting={deleteOrdersMutation.isPending}
          onRefunded={(updated) => {
            setSelectedOrder(updated);
            queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
            queryClient.invalidateQueries({ queryKey: ['orders'] });
          }}
        />
      )}
    </AdminLayout>
  );
};
