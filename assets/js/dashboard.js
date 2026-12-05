(function () {
  var navLinks = document.querySelectorAll('[data-page]');
  var pages = document.querySelectorAll('[data-view]');
  var title = document.getElementById('breadcrumbTitle');
  var dialog = document.getElementById('recordDialog');
  var form = document.getElementById('recordForm');
  var fields = document.getElementById('dialogFields');
  var formError = document.getElementById('dialogError');
  var currentType = '';
  var editingId = null;
  var toastTimer;
  var data = {
    customers: [], suppliers: [], orders: [], inventory: [], invoices: [], purchases: [],
    quotations: [], reportHeaders: []
  };
  var reportTableState = {
    stock: { page: 1, pageSize: 15 },
    sales: { page: 1, pageSize: 10 }
  };
  var invoiceTableState = { page: 1, pageSize: 10, query: '' };
  var names = {
    overview: 'Dashboard',
    orders: 'Tailoring Orders',
    customers: 'Customers',
    suppliers: 'Supplier Master',
    inventory: 'Inventory',
    purchases: 'Purchase Entry',
    quotations: 'Quotation',
    billing: 'Sales Billing',
    'report-headers': 'Report Header',
    reports: 'Sales Report',
    'stock-report': 'Stock Report'
  };
  var configs = {
    customer: {
      title: 'Add customer',
      endpoint: '/api/customers',
      fields: [
        { name: 'name', label: 'Customer name', type: 'text', required: true, maxLength: 120 },
        { name: 'phone', label: 'Phone number', type: 'tel', maxLength: 30 },
        { name: 'email', label: 'Email address', type: 'email', maxLength: 254 }
      ]
    },
    supplier: {
      title: 'Add Supplier',
      endpoint: '/api/suppliers',
      fields: [
        { name: 'name', label: 'Supplier Name', type: 'text', required: true, maxLength: 200, placeholder: 'Full Name' },
        { name: 'status', label: 'Status', type: 'select', required: true, value: 'Active', options: ['Active', 'Inactive'] },
        { name: 'mobile', label: 'Mobile', type: 'tel', required: true, maxLength: 30, placeholder: '10-digit mobile' },
        { name: 'email', label: 'Email', type: 'email', maxLength: 254, placeholder: 'email@example.com' },
        { name: 'gstNumber', label: 'GST No', type: 'text', maxLength: 15, placeholder: 'E.G. 27AAAAA0000A1Z5' }
      ]
    },
    order: {
      title: 'New Tailoring Order',
      endpoint: '/api/orders',
      fields: [
        { name: 'customerId', label: 'Customer', type: 'customer', required: true },
        { name: 'orderDate', label: 'Order date', type: 'date', required: true, today: true },
        { name: 'dueDate', label: 'Delivery date', type: 'date', required: true },
        { name: 'advancePaid', label: 'Advance paid (₹)', type: 'number', min: 0, step: '0.01', value: '0' },
        { name: 'status', label: 'Status', type: 'select', required: true, value: 'In progress', options: ['In progress', 'Ready', 'Completed', 'Cancelled'] },
        { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 4000, placeholder: 'Measurements or special instructions...' }
      ]
    },
    inventory: {
      title: 'Add inventory item',
      endpoint: '/api/inventory',
      fields: [
        { name: 'name', label: 'Item name', type: 'text', required: true, maxLength: 150 },
        { name: 'category', label: 'Category', type: 'text', required: true, maxLength: 80 },
        { name: 'quantity', label: 'Quantity in stock', type: 'number', required: true, min: 0, step: '0.01' },
        { name: 'unit', label: 'Unit (m, pcs, spool)', type: 'text', required: true, maxLength: 20, value: 'pcs' },
        { name: 'reorderLevel', label: 'Reorder level', type: 'number', required: true, min: 0, step: '0.01', value: '0' },
        { name: 'unitCost', label: 'Unit cost (₹)', type: 'number', required: true, min: 0, step: '0.01', value: '0' },
        { name: 'saleRate', label: 'Sale rate (₹)', type: 'number', min: 0, step: '0.01', value: '0' },
        { name: 'gstPercent', label: 'GST (%)', type: 'number', min: 0, max: 100, step: '0.01', value: '0' }
      ]
    },
    invoice: {
      title: 'New Sales Bill',
      endpoint: '/api/invoices',
      fields: [
        { name: 'customerId', label: 'Customer', type: 'customer', required: true, section: 'invoice-details' },
        { name: 'billDate', label: 'Bill date', type: 'date', required: true, today: true, section: 'invoice-details' },
        { name: 'invoiceNumber', label: 'Bill number', type: 'readonly', value: 'Assigned when saved', section: 'invoice-details' },
        { name: 'dueDate', label: 'Due date', type: 'date', section: 'invoice-details' },
        { name: 'discount', label: 'Discount (₹)', type: 'number', min: 0, step: '0.01', value: '0', section: 'invoice-details' },
        { name: 'paidAmount', label: 'Paid amount (₹)', type: 'number', min: 0, step: '0.01', value: '0', section: 'invoice-payment' },
        { name: 'remainingAmount', label: 'Remaining (₹)', type: 'calculated', section: 'invoice-payment' },
        { name: 'paymentCategory', label: 'Payment category', type: 'select', required: true, options: ['Offline', 'Online', 'Bank Transfer'], section: 'invoice-payment' },
        { name: 'paymentMode', label: 'Payment mode', type: 'select', required: true, options: ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'], section: 'invoice-payment' },
        { name: 'paymentDate', label: 'Payment date', type: 'date', required: true, today: true, section: 'invoice-payment' },
        { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 4000, placeholder: 'Optional notes...', section: 'invoice-payment' }
      ]
    },
    purchase: {
      title: 'New Purchase Entry',
      endpoint: '/api/purchases',
      fields: [
        { name: 'supplierName', label: 'Supplier', type: 'supplier', required: true, section: 'purchase-details' },
        { name: 'purchaseDate', label: 'Purchase date', type: 'date', required: true, today: true, section: 'purchase-details' },
        { name: 'invoiceNumber', label: 'Invoice number', type: 'text', maxLength: 50, placeholder: 'e.g. INV-2026-001', section: 'purchase-details' },
        { name: 'discount', label: 'Discount (₹)', type: 'number', min: 0, step: '0.01', value: '0', section: 'purchase-payment' },
        { name: 'paidAmount', label: 'Paid amount (₹)', type: 'number', min: 0, step: '0.01', value: '0', section: 'purchase-payment' },
        { name: 'remainingAmount', label: 'Remaining (₹)', type: 'calculated', section: 'purchase-payment' },
        { name: 'paymentCategory', label: 'Payment category', type: 'select', required: true, options: ['Offline', 'Online', 'Bank Transfer', 'Cash', 'Bank', 'Other'], section: 'purchase-payment' },
        { name: 'paymentMode', label: 'Payment mode', type: 'select', required: true, options: ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'], section: 'purchase-payment' },
        { name: 'paymentDate', label: 'Payment date', type: 'date', required: true, today: true, section: 'purchase-payment' },
        { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 4000, placeholder: 'Optional notes...', section: 'purchase-payment' }
      ]
    },
    quotation: {
      title: 'New Quotation',
      endpoint: '/api/quotations',
      fields: [
        { name: 'customerId', label: 'Customer', type: 'customer', required: true, section: 'quotation-details' },
        { name: 'quoteDate', label: 'Quotation date', type: 'date', required: true, today: true, section: 'quotation-details' },
        { name: 'quoteNumber', label: 'Quotation number', type: 'readonly', value: 'Assigned when saved', section: 'quotation-details' },
        { name: 'validUntil', label: 'Valid until', type: 'date', section: 'quotation-details' },
        { name: 'discount', label: 'Discount (₹)', type: 'number', min: 0, step: '0.01', value: '0', section: 'quotation-details' },
        { name: 'status', label: 'Status', type: 'select', required: true, value: 'Draft', options: ['Draft', 'Sent', 'Accepted', 'Rejected'], section: 'quotation-details' },
        { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 4000, placeholder: 'Optional notes...', section: 'quotation-details' }
      ]
    },
    'report-header': {
      title: 'Add New Report Header',
      endpoint: '/api/report-headers',
      fields: [
        { name: 'name', label: 'Report header name', type: 'select', required: true, options: ['Invoice', 'Quotation'] },
        { name: 'status', label: 'Status', type: 'select', required: true, value: 'Active', options: ['Active', 'Inactive'] },
        { name: 'termsConditions', label: 'Terms and Condition', type: 'textarea', maxLength: 10000, placeholder: 'Terms and conditions...' },
        { name: 'bankDetails', label: 'Bank details', type: 'textarea', maxLength: 5000, placeholder: 'Bank details लिहा...' },
        { name: 'signature', label: 'Signature', type: 'textarea', maxLength: 500, placeholder: 'Signature details लिहा...' }
      ]
    }
  };

  fetch('/api/me').then(function (response) {
    if (!response.ok) throw new Error('Session is no longer valid.');
    return response.json();
  }).then(function (session) {
    var firstName = session.username.split(/\s+/)[0];
    document.getElementById('userName').textContent = session.username;
    document.getElementById('userAvatar').textContent = firstName.charAt(0).toUpperCase();
    document.getElementById('sidebarUserName').textContent = session.username;
    document.getElementById('sidebarUserAvatar').textContent = firstName.charAt(0).toUpperCase();
  }).catch(function (error) {
    console.error('Could not load the signed-in user:', error);
    window.location.replace('/');
  });

  function showPage(pageName) {
    if (!names[pageName]) pageName = 'overview';
    pages.forEach(function (page) {
      page.classList.toggle('active', page.getAttribute('data-view') === pageName);
    });
    var activeSection = null;
    navLinks.forEach(function (link) {
      var isActive = link.getAttribute('data-page') === pageName;
      link.classList.toggle('active', isActive);
      if (isActive) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
      if (isActive) activeSection = link.closest('.db-nav-section-block');
    });
    document.querySelectorAll('.db-nav-section-block').forEach(function (section) {
      var isOpen = section === activeSection;
      section.classList.toggle('is-open', isOpen);
      section.querySelector('.db-nav-section-toggle').setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    title.textContent = names[pageName];
    document.title = names[pageName] + ' – Tailoring ERP';
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('menuButton').setAttribute('aria-expanded', 'false');
  }

  function showToast(message, variant) {
    var toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.toggle('db-toast-success', variant === 'success');
    toast.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove('visible');
    }, 3200);
  }

  function saveButtonLabel(type, isUpdate) {
    var labels = {
      order: 'Tailoring Order',
      invoice: 'Sales Bill',
      purchase: 'Purchase Entry',
      quotation: 'Quotation',
      'report-header': 'Report Header'
    };
    return labels[type] ? (isUpdate ? 'Update ' : 'Save ') + labels[type] : isUpdate ? 'Update' : 'Save';
  }

  function makeCell(row, value, className) {
    var cell = document.createElement('td');
    cell.textContent = value === null || value === undefined || value === '' ? '—' : value;
    if (className) cell.className = className;
    row.appendChild(cell);
    return cell;
  }

  function makeStatusCell(row, label, className) {
    var cell = document.createElement('td');
    var badge = document.createElement('span');
    badge.className = 'db-status ' + className;
    badge.textContent = label;
    cell.appendChild(badge);
    row.appendChild(cell);
  }

  function makeActionCell(row, type, record) {
    var cell = document.createElement('td');
    if (['order', 'invoice', 'purchase', 'quotation'].includes(type)) {
      var viewButton = document.createElement('button');
      viewButton.type = 'button';
      viewButton.className = 'db-edit-button db-document-view-button';
      viewButton.innerHTML = '<i class="fa-solid fa-eye"></i> View';
      viewButton.addEventListener('click', function () { openDocumentPreview(type, record, false); });
      cell.appendChild(viewButton);

      var printButton = document.createElement('button');
      printButton.type = 'button';
      printButton.className = 'db-edit-button db-document-print-button';
      printButton.innerHTML = '<i class="fa-solid fa-print"></i> Print';
      printButton.addEventListener('click', function () { openDocumentPreview(type, record, true); });
      cell.appendChild(printButton);
    }
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'db-edit-button';
    button.innerHTML = '<i class="fa-solid fa-pen"></i> Edit';
    var recordLabel = record.orderNumber || record.invoiceNumber ||
      record.supplierName || record.quoteNumber || record.name || 'record';
    button.setAttribute('aria-label', 'Edit ' + recordLabel);
    button.addEventListener('click', function () { openEdit(type, record); });
    cell.appendChild(button);
    row.appendChild(cell);
  }

  function setEmpty(tableId, columns, message) {
    var body = document.getElementById(tableId);
    body.replaceChildren();
    var row = document.createElement('tr');
    var cell = document.createElement('td');
    cell.colSpan = columns;
    cell.textContent = message;
    row.appendChild(cell);
    body.appendChild(row);
  }

  function displayDate(value) {
    if (!value) return '—';
    var date = new Date(value + 'T00:00:00');
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  }

  function displayShortDate(value) {
    if (!value) return '—';
    var date = new Date(value + 'T00:00:00');
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(date);
  }

  function money(value) {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2
    }).format(Number(value) || 0);
  }

  function statusClass(status) {
    if (status === 'Ready' || status === 'Completed' || status === 'Paid' || status === 'In stock') return 'status-ready';
    if (status === 'Cancelled' || status === 'Overdue' || status === 'Out of stock') return 'status-cancelled';
    if (status === 'Low stock') return 'status-due';
    if (status === 'In progress') return 'status-progress';
    return 'status-due';
  }

  function renderOrders() {
    ['overviewOrdersTable', 'ordersTable'].forEach(function (tableId) {
      var body = document.getElementById(tableId);
      var isOverview = tableId === 'overviewOrdersTable';
      var orders = isOverview ? data.orders.slice(0, 5) : data.orders;
      body.replaceChildren();
      if (!orders.length) return setEmpty(tableId, isOverview ? 5 : 7, 'No orders yet. Select “Create an order” to add one.');
      orders.forEach(function (order) {
        var row = document.createElement('tr');
        makeCell(row, (isOverview ? '' : '#') + order.orderNumber, 'db-order-id');
        makeCell(row, order.customerName);
        makeCell(row, order.itemName);
        makeCell(row, isOverview ? displayShortDate(order.dueDate) : displayDate(order.dueDate));
        if (!isOverview) makeCell(row, money(order.amount));
        makeStatusCell(row, order.status, statusClass(order.status));
        if (!isOverview) makeActionCell(row, 'order', order);
        body.appendChild(row);
      });
    });
    var count = data.orders.length;
    var orderCards = document.querySelectorAll('[data-view="orders"] .db-stat-card > strong');
    var progress = data.orders.filter(function (order) { return order.status === 'In progress'; }).length;
    var ready = data.orders.filter(function (order) { return order.status === 'Ready'; }).length;
    var openOrders = data.orders.filter(function (order) {
      return order.status !== 'Completed' && order.status !== 'Cancelled';
    }).length;
    var orderCount = document.querySelector('.db-nav-count');
    if (orderCount) {
      orderCount.textContent = String(openOrders);
      orderCount.hidden = openOrders === 0;
      orderCount.setAttribute('aria-label', openOrders + ' open orders');
    }
    var weekEnd = new Date();
    weekEnd.setDate(weekEnd.getDate() + 7);
    var dueSoon = data.orders.filter(function (order) {
      if (!order.dueDate || order.status === 'Completed' || order.status === 'Cancelled') return false;
      var due = new Date(order.dueDate + 'T00:00:00');
      return due >= new Date(new Date().toDateString()) && due <= weekEnd;
    }).length;
    [count, progress, ready, dueSoon].forEach(function (value, index) {
      if (orderCards[index]) orderCards[index].textContent = String(value);
    });
  }

  function renderCustomers() {
    var body = document.getElementById('customersTable');
    body.replaceChildren();
    if (!data.customers.length) setEmpty('customersTable', 7, 'No customers yet. Add a customer to get started.');
    data.customers.forEach(function (customer) {
      var customerOrders = data.orders.filter(function (order) { return order.customerId === customer.id; });
      var row = document.createElement('tr');
      var customerCell = document.createElement('td');
      var avatar = document.createElement('span');
      avatar.className = 'db-table-avatar';
      avatar.textContent = customer.name.split(/\s+/).map(function (part) { return part.charAt(0); }).join('').slice(0, 2).toUpperCase();
      customerCell.appendChild(avatar);
      customerCell.appendChild(document.createTextNode(customer.name));
      row.appendChild(customerCell);
      makeCell(row, customer.phone);
      makeCell(row, customerOrders.length ? customerOrders[0].itemName : 'No orders');
      makeCell(row, String(customerOrders.length));
      makeCell(row, money(customerOrders.reduce(function (total, order) { return total + Number(order.amount); }, 0)));
      makeStatusCell(row, customerOrders.length ? 'Customer' : 'New', customerOrders.length ? 'status-ready' : 'status-progress');
      makeActionCell(row, 'customer', customer);
      body.appendChild(row);
    });
    var cards = document.querySelectorAll('[data-view="customers"] .db-stat-card > strong');
    if (cards[0]) cards[0].textContent = String(data.customers.length);
    if (cards[1]) cards[1].textContent = String(data.customers.filter(function (customer) { return customer.phone; }).length);
    if (cards[2]) cards[2].textContent = String(data.customers.filter(function (customer) {
      return data.orders.some(function (order) { return order.customerId === customer.id; });
    }).length);
    if (cards[3]) cards[3].textContent = String(data.customers.filter(function (customer) { return customer.email; }).length);
  }

  function renderSuppliers() {
    var body = document.getElementById('suppliersTable');
    body.replaceChildren();
    if (!data.suppliers.length) setEmpty('suppliersTable', 7, 'No suppliers yet. Select “Add Supplier” to create one.');
    data.suppliers.forEach(function (supplier, index) {
      var row = document.createElement('tr');
      makeCell(row, String(index + 1));
      makeCell(row, supplier.name);
      makeCell(row, supplier.mobile);
      makeCell(row, supplier.email);
      makeCell(row, supplier.gstNumber);
      makeStatusCell(row, supplier.status, supplier.status === 'Active' ? 'status-ready' : 'status-cancelled');
      makeActionCell(row, 'supplier', supplier);
      body.appendChild(row);
    });
  }

  function renderInventory() {
    var body = document.getElementById('inventoryTable');
    body.replaceChildren();
    if (!data.inventory.length) setEmpty('inventoryTable', 9, 'No inventory items yet. Add an item to track stock.');
    data.inventory.forEach(function (item) {
      var row = document.createElement('tr');
      var stockStatus = Number(item.quantity) <= 0 ? 'Out of stock' :
        Number(item.quantity) <= Number(item.reorderLevel) ? 'Low stock' : 'In stock';
      makeCell(row, item.name);
      makeCell(row, item.category);
      makeCell(row, item.quantity + ' ' + item.unit);
      makeCell(row, item.reorderLevel + ' ' + item.unit);
      makeCell(row, money(item.unitCost) + ' / ' + item.unit);
      makeCell(row, money(Number(item.saleRate || 0) || Number(item.unitCost || 0)) + ' / ' + item.unit);
      makeCell(row, Number(item.gstPercent || 0) + '%');
      makeStatusCell(row, stockStatus, statusClass(stockStatus));
      makeActionCell(row, 'inventory', item);
      body.appendChild(row);
    });
    var cards = document.querySelectorAll('[data-view="inventory"] .db-stat-card > strong');
    var low = data.inventory.filter(function (item) {
      return Number(item.quantity) > 0 && Number(item.quantity) <= Number(item.reorderLevel);
    }).length;
    var out = data.inventory.filter(function (item) { return Number(item.quantity) <= 0; }).length;
    var value = data.inventory.reduce(function (total, item) {
      return total + Number(item.quantity) * Number(item.unitCost);
    }, 0);
    [data.inventory.length, low, money(value), out].forEach(function (value, index) {
      if (cards[index]) cards[index].textContent = typeof value === 'string' ? value : String(value);
    });
  }

  function renderInvoices() {
    var body = document.getElementById('invoicesTable');
    body.replaceChildren();
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var query = invoiceTableState.query.trim().toLowerCase();
    var matchingInvoices = data.invoices.filter(function (invoice) {
      return !query || [
        invoice.invoiceNumber, invoice.customerName, invoice.customerPhone,
        displayDate(invoice.billDate || invoice.issuedDate)
      ].some(function (value) { return String(value || '').toLowerCase().includes(query); });
    });
    var pageCount = Math.max(1, Math.ceil(matchingInvoices.length / invoiceTableState.pageSize));
    invoiceTableState.page = Math.min(invoiceTableState.page, pageCount);
    var start = (invoiceTableState.page - 1) * invoiceTableState.pageSize;
    var visibleInvoices = matchingInvoices.slice(start, start + invoiceTableState.pageSize);
    if (!data.invoices.length) {
      setEmpty('invoicesTable', 11, 'No bills yet. Select “Add Sale Bill” to create one.');
    } else if (!matchingInvoices.length) {
      setEmpty('invoicesTable', 11, 'No bills match your search.');
    }
    visibleInvoices.forEach(function (invoice, index) {
      var isOverdue = invoice.status !== 'Paid' && invoice.dueDate &&
        new Date(invoice.dueDate + 'T00:00:00') < today;
      var label = isOverdue ? 'Overdue' : invoice.status === 'Paid' ? 'Paid' :
        invoice.status === 'Partially paid' ? 'Partial' : 'Credit';
      var row = document.createElement('tr');
      makeCell(row, String(start + index + 1));
      makeCell(row, invoice.invoiceNumber, 'db-order-id');
      makeCell(row, displayDate(invoice.billDate || invoice.issuedDate));
      makeCell(row, invoice.customerName);
      makeCell(row, invoice.customerPhone);
      makeCell(row, money(invoice.subtotal));
      makeCell(row, money(invoice.discount || 0));
      makeCell(row, money(invoice.paidAmount || 0));
      makeCell(row, money(Math.max(0, Number(invoice.amount || 0) - Number(invoice.paidAmount || 0))));
      makeStatusCell(row, label, statusClass(label));
      makeActionCell(row, 'invoice', invoice);
      body.appendChild(row);
    });
    var rangeStart = matchingInvoices.length ? start + 1 : 0;
    var rangeEnd = matchingInvoices.length ? Math.min(start + invoiceTableState.pageSize, matchingInvoices.length) : 0;
    document.getElementById('invoiceTableSummary').textContent =
      'Showing ' + rangeStart + ' to ' + rangeEnd + ' of ' + matchingInvoices.length + ' entries';
    document.getElementById('invoicePageSize').value = String(invoiceTableState.pageSize);
    document.getElementById('invoicePrevious').disabled = invoiceTableState.page <= 1;
    document.getElementById('invoiceNext').disabled = invoiceTableState.page >= pageCount;
    var cards = document.querySelectorAll('[data-view="billing"] .db-stat-card > strong');
    var paid = data.invoices.filter(function (invoice) { return invoice.status === 'Paid'; });
    var unpaid = data.invoices.filter(function (invoice) { return invoice.status !== 'Paid'; });
    var overdue = unpaid.filter(function (invoice) {
      return invoice.dueDate && new Date(invoice.dueDate + 'T00:00:00') < today;
    });
    [money(data.invoices.reduce(function (sum, invoice) { return sum + Number(invoice.paidAmount || 0); }, 0)),
      money(unpaid.reduce(function (sum, invoice) { return sum + Number(invoice.amount) - Number(invoice.paidAmount || 0); }, 0)),
      money(overdue.reduce(function (sum, invoice) { return sum + Number(invoice.amount) - Number(invoice.paidAmount || 0); }, 0)),
      String(data.invoices.length)].forEach(function (value, index) {
      if (cards[index]) cards[index].textContent = value;
    });
  }

  function setInvoicePageSize(value) {
    var pageSize = Number(value);
    if (![10, 25, 50, 100].includes(pageSize)) return;
    invoiceTableState.pageSize = pageSize;
    invoiceTableState.page = 1;
    renderInvoices();
  }

  function renderSales() {
    var body = document.getElementById('overviewSalesTable');
    body.replaceChildren();
    var recentInvoices = data.invoices.slice(0, 5);
    if (!recentInvoices.length) return setEmpty('overviewSalesTable', 4, 'No sales recorded yet.');
    recentInvoices.forEach(function (invoice) {
      var row = document.createElement('tr');
      makeCell(row, invoice.invoiceNumber, 'db-order-id');
      makeCell(row, invoice.customerName);
      makeCell(row, displayDate(invoice.issuedDate));
      makeCell(row, money(invoice.amount), 'db-sales-amount');
      body.appendChild(row);
    });
  }

  function renderPurchases() {
    var body = document.getElementById('purchasesTable');
    body.replaceChildren();
    if (!data.purchases.length) setEmpty('purchasesTable', 8, 'No purchase entries yet. Select “Add Purchase Entry” to create one.');
    data.purchases.forEach(function (purchase) {
      var row = document.createElement('tr');
      makeCell(row, purchase.supplierName);
      makeCell(row, purchase.invoiceNumber);
      makeCell(row, displayDate(purchase.purchaseDate));
      makeCell(row, money(purchase.subtotal));
      makeCell(row, money(purchase.amount));
      makeCell(row, money(purchase.paidAmount));
      makeCell(row, money(purchase.pendingAmount));
      makeActionCell(row, 'purchase', purchase);
      body.appendChild(row);
    });
    var cards = document.querySelectorAll('[data-view="purchases"] .db-stat-card > strong');
    var total = data.purchases.reduce(function (sum, purchase) {
      return sum + Number(purchase.amount);
    }, 0);
    var pending = data.purchases.reduce(function (sum, purchase) {
      return sum + Number(purchase.pendingAmount);
    }, 0);
    var suppliers = new Set(data.purchases.map(function (purchase) { return purchase.supplierName; }));
    [String(data.purchases.length), money(total), money(pending), String(suppliers.size)]
      .forEach(function (value, index) {
        if (cards[index]) cards[index].textContent = value;
      });
  }

  function renderQuotations() {
    var body = document.getElementById('quotationsTable');
    body.replaceChildren();
    if (!data.quotations.length) setEmpty('quotationsTable', 7, 'No quotations yet. Select “Create Quotation” to prepare one.');
    data.quotations.forEach(function (quotation) {
      var row = document.createElement('tr');
      makeCell(row, quotation.quoteNumber, 'db-order-id');
      makeCell(row, quotation.customerName);
      makeCell(row, displayDate(quotation.quotedDate));
      makeCell(row, displayDate(quotation.validUntil));
      makeCell(row, money(quotation.amount));
      makeStatusCell(row, quotation.status || 'Draft', statusClass(quotation.status || 'Draft'));
      makeActionCell(row, 'quotation', quotation);
      body.appendChild(row);
    });
    var cards = document.querySelectorAll('[data-view="quotations"] .db-stat-card > strong');
    var total = data.quotations.reduce(function (sum, quotation) {
      return sum + Number(quotation.amount);
    }, 0);
    var customers = new Set(data.quotations.map(function (quotation) { return quotation.customerId; }));
    [String(data.quotations.length), money(total), String(customers.size),
      money(data.quotations.length ? total / data.quotations.length : 0)]
      .forEach(function (value, index) {
        if (cards[index]) cards[index].textContent = value;
      });
  }

  function renderReportHeaders() {
    var body = document.getElementById('reportHeadersTable');
    body.replaceChildren();
    if (!data.reportHeaders.length) {
      return setEmpty('reportHeadersTable', 4, 'No report headers found. Add an invoice or quotation header.');
    }
    data.reportHeaders.forEach(function (header, index) {
      var row = document.createElement('tr');
      makeCell(row, String(index + 1));
      makeCell(row, header.name);
      makeStatusCell(row, header.status, header.status === 'Active' ? 'status-ready' : 'status-cancelled');
      makeActionCell(row, 'report-header', header);
      body.appendChild(row);
    });
  }

  function renderOverviewStats() {
    var cards = document.querySelectorAll('[data-view="overview"] .db-stat-card > strong');
    var totalOrders = data.orders.length;
    var pendingOrders = data.orders.filter(function (order) {
      return order.status !== 'Completed' && order.status !== 'Cancelled';
    }).length;
    var deliveredOrders = data.orders.filter(function (order) {
      return order.status === 'Completed';
    }).length;
    var purchaseTotal = data.purchases.reduce(function (sum, purchase) {
      return sum + Number(purchase.amount);
    }, 0);
    [String(totalOrders),
      String(pendingOrders),
      String(deliveredOrders),
      money(purchaseTotal)]
      .forEach(function (value, index) {
        if (cards[index]) cards[index].textContent = value;
      });
    var orderCount = document.querySelector('.db-nav-count');
    if (orderCount) orderCount.textContent = String(data.orders.length);
  }

  function renderReportTable(reportName, rows, emptyMessage) {
    var state = reportTableState[reportName];
    var prefix = reportName === 'stock' ? 'stockReport' : 'salesReport';
    var columnCount = reportName === 'stock' ? 3 : 5;
    var pageCount = Math.max(1, Math.ceil(rows.length / state.pageSize));
    state.page = Math.min(state.page, pageCount);
    var firstIndex = (state.page - 1) * state.pageSize;
    var lastIndex = Math.min(firstIndex + state.pageSize, rows.length);
    var body = document.getElementById(prefix + 'Rows');
    body.replaceChildren();

    if (!rows.length) {
      var emptyRow = document.createElement('tr');
      var emptyCell = document.createElement('td');
      emptyCell.colSpan = columnCount;
      emptyCell.className = 'db-report-empty';
      emptyCell.textContent = emptyMessage;
      emptyRow.appendChild(emptyCell);
      body.appendChild(emptyRow);
    } else {
      rows.forEach(function (values, index) {
        var row = document.createElement('tr');
        var hiddenByPage = index < firstIndex || index >= lastIndex;
        row.hidden = hiddenByPage;
        row.setAttribute('data-report-paged-hidden', hiddenByPage ? 'true' : 'false');
        values.forEach(function (value) {
          var cell = document.createElement('td');
          cell.textContent = value;
          row.appendChild(cell);
        });
        body.appendChild(row);
      });
    }

    document.getElementById(prefix + 'Summary').textContent = rows.length
      ? 'Showing ' + (firstIndex + 1) + ' to ' + lastIndex + ' of ' + rows.length + ' entries'
      : 'Showing 0 to 0 of 0 entries';
    var pageNumbers = document.getElementById(prefix + 'PageNumbers');
    pageNumbers.replaceChildren();
    for (var page = 1; page <= pageCount; page += 1) {
      var pageButton = document.createElement('button');
      pageButton.type = 'button';
      pageButton.textContent = String(page);
      pageButton.setAttribute('aria-label', 'Page ' + page);
      pageButton.setAttribute('data-page', String(page));
      if (page === state.page) pageButton.setAttribute('aria-current', 'page');
      pageButton.addEventListener('click', function () {
        state.page = Number(this.getAttribute('data-page'));
        if (reportName === 'stock') renderStockReport();
        else renderSalesReport();
      });
      pageNumbers.appendChild(pageButton);
    }
    document.getElementById(prefix + 'Previous').disabled = state.page === 1;
    document.getElementById(prefix + 'Next').disabled = state.page === pageCount;
  }

  function addReportOption(select, label, value) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }

  function populateStockProductOptions(preserveSelection) {
    var productSelect = document.getElementById('stockReportProduct');
    var previousValue = preserveSelection ? productSelect.value : '';
    var category = document.getElementById('stockReportCategory').value;
    productSelect.replaceChildren();
    addReportOption(productSelect, 'All products', '');
    data.inventory.filter(function (item) {
      return !category || item.category === category;
    }).forEach(function (item) {
      addReportOption(productSelect, item.name, String(item.id));
    });
    if (previousValue && Array.from(productSelect.options).some(function (option) {
      return option.value === previousValue;
    })) {
      productSelect.value = previousValue;
    }
  }

  function populateStockReportFilters() {
    var categorySelect = document.getElementById('stockReportCategory');
    var previousValue = categorySelect.value;
    var categories = Array.from(new Set(data.inventory.map(function (item) {
      return item.category;
    }).filter(Boolean))).sort(function (left, right) {
      return left.localeCompare(right);
    });
    categorySelect.replaceChildren();
    addReportOption(categorySelect, 'All categories', '');
    categories.forEach(function (category) {
      addReportOption(categorySelect, category, category);
    });
    if (categories.indexOf(previousValue) !== -1) categorySelect.value = previousValue;
    populateStockProductOptions(true);
  }

  function renderStockReport() {
    var category = document.getElementById('stockReportCategory').value;
    var productId = document.getElementById('stockReportProduct').value;
    var query = document.getElementById('stockReportSearch').value.trim().toLowerCase();
    var rows = data.inventory.filter(function (item) {
      return (!category || item.category === category) &&
        (!productId || String(item.id) === productId);
    }).filter(function (item) {
      return [item.category, item.name, item.quantity, item.unit].join(' ').toLowerCase().indexOf(query) !== -1;
    }).map(function (item) {
      var quantity = Number(item.quantity).toLocaleString('en-IN', { maximumFractionDigits: 2 });
      return [item.category, item.name, quantity + (item.unit ? ' ' + item.unit : '')];
    });
    var caption = ['Category: ' + (category || 'All'), 'Product: ' +
      (productId ? document.getElementById('stockReportProduct').selectedOptions[0].textContent : 'All')];
    document.getElementById('stockReportPrintCaption').textContent = caption.join(' | ');
    renderReportTable('stock', rows, 'No stock items match the selected filters.');
  }

  function selectedSalesInvoices() {
    var fromDate = document.getElementById('salesReportFrom').value;
    var toDate = document.getElementById('salesReportTo').value;
    var error = document.getElementById('salesReportError');
    if (fromDate && toDate && fromDate > toDate) {
      error.textContent = 'From Date must be on or before To Date.';
      return null;
    }
    error.textContent = '';
    return data.invoices.filter(function (invoice) {
      return (!fromDate || invoice.issuedDate >= fromDate) &&
        (!toDate || invoice.issuedDate <= toDate);
    });
  }

  function displayReportDate(value) {
    if (!value) return 'Any date';
    var parts = value.split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString('en-GB');
  }

  function renderSalesReport() {
    var invoices = selectedSalesInvoices();
    if (!invoices) return;

    var query = document.getElementById('salesReportSearch').value.trim().toLowerCase();
    var rows = invoices.filter(function (invoice) {
      return [invoice.invoiceNumber, invoice.issuedDate, invoice.customerName, invoice.amount, invoice.status]
        .join(' ').toLowerCase().indexOf(query) !== -1;
    }).map(function (invoice) {
      return [
        invoice.invoiceNumber || '—',
        displayReportDate(invoice.issuedDate),
        invoice.customerName,
        money(Number(invoice.amount)),
        invoice.status
      ];
    });
    var totalSales = invoices.reduce(function (sum, invoice) { return sum + Number(invoice.amount); }, 0);
    var customerIds = new Set(invoices.map(function (invoice) { return String(invoice.customerId); }));
    document.getElementById('reportRevenue').textContent = money(totalSales);
    document.getElementById('reportBillCount').textContent = String(invoices.length);
    document.getElementById('reportCustomerCount').textContent = String(customerIds.size);
    document.getElementById('reportAverageInvoice').textContent =
      money(invoices.length ? totalSales / invoices.length : 0);
    document.getElementById('salesReportPrintCaption').textContent =
      'Period: ' + displayReportDate(document.getElementById('salesReportFrom').value) +
      ' to ' + displayReportDate(document.getElementById('salesReportTo').value);
    renderReportTable('sales', rows, 'No sales invoices found for the selected dates.');
  }

  function renderReports() {
    var now = new Date();
    var monthTotals = new Map();
    var monthKeys = [];
    var monthDates = [];
    for (var index = 0; index < 7; index += 1) {
      var month = new Date(now.getFullYear(), now.getMonth() + index - 6, 1);
      var key = month.getFullYear() + '-' + String(month.getMonth() + 1).padStart(2, '0');
      monthKeys.push(key);
      monthDates.push(month);
      monthTotals.set(key, 0);
    }

    data.invoices.forEach(function (invoice) {
      if (!invoice.issuedDate) return;
      var date = new Date(invoice.issuedDate + 'T00:00:00');
      if (Number.isNaN(date.getTime())) return;
      var key = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
      if (monthTotals.has(key)) {
        monthTotals.set(key, monthTotals.get(key) + Number(invoice.amount));
      }
    });

    var values = monthKeys.map(function (key) { return monthTotals.get(key); });
    var peak = Math.max.apply(null, values);
    document.querySelectorAll('[data-report-month]').forEach(function (bar) {
      var barIndex = Number(bar.getAttribute('data-report-month'));
      var amount = values[barIndex];
      var fill = bar.querySelector('span');
      fill.hidden = amount <= 0;
      bar.style.setProperty('--report-bar', amount > 0 ? Math.max(12, amount / peak * 100) + '%' : '0%');
      bar.querySelector('small').textContent = new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(monthDates[barIndex]);
      bar.querySelector('b').textContent = compactMoney(amount);
    });

    var totalSales = data.invoices.reduce(function (sum, invoice) { return sum + Number(invoice.amount); }, 0);

    var currentSales = values[6];
    var previousSales = values[5];
    var insight;
    if (!totalSales) {
      insight = 'No sales are recorded yet. Create an invoice to start tracking sales.';
    } else if (previousSales > 0) {
      var change = Math.round(Math.abs((currentSales - previousSales) / previousSales) * 100);
      insight = 'Sales are ' + (currentSales >= previousSales ? 'up ' : 'down ') +
        change + '% compared with last month.';
    } else {
      insight = 'You recorded ' + money(currentSales) + ' in sales this month.';
    }
    document.getElementById('reportInsight').textContent = insight;
    renderSalesReport();
  }

  function compactMoney(value) {
    if (value >= 100000) return '₹' + (value / 100000).toFixed(1) + 'L';
    if (value >= 1000) return '₹' + (value / 1000).toFixed(1) + 'k';
    return money(value);
  }

  function applySearches() {
    document.querySelectorAll('[data-table-search]').forEach(function (input) {
      var query = input.value.trim().toLowerCase();
      var table = input.closest('.db-card').querySelector('tbody');
      table.querySelectorAll('tr').forEach(function (row) {
        row.hidden = row.textContent.toLowerCase().indexOf(query) === -1;
      });
    });
  }

  function renderData() {
    renderOrders();
    renderCustomers();
    renderSuppliers();
    renderInventory();
    renderInvoices();
    renderSales();
    renderPurchases();
    renderQuotations();
    renderReportHeaders();
    renderOverviewStats();
    populateStockReportFilters();
    renderStockReport();
    renderReports();
    applySearches();
  }

  function currentDateInputValue() {
    var today = new Date();
    return today.getFullYear() + '-' +
      String(today.getMonth() + 1).padStart(2, '0') + '-' +
      String(today.getDate()).padStart(2, '0');
  }

  function loadData() {
    return fetch('/api/dashboard-data').then(function (response) {
      return response.json().then(function (result) {
        if (!response.ok) throw new Error(result.error || 'Could not load business data.');
        return result;
      });
    }).then(function (result) {
      data = result;
      renderData();
    });
  }

  function addField(config, parent, record) {
    parent = parent || fields;
    var label = document.createElement('label');
    label.className = 'db-dialog-field';
    label.dataset.fieldName = config.name;
    label.appendChild(document.createTextNode(config.label + (config.required ? ' *' : '')));
    var input;
    if (config.type === 'supplier') {
      var supplierField = document.createElement('div');
      supplierField.className = 'db-dialog-field db-supplier-select-field';
      supplierField.dataset.fieldName = config.name;
      supplierField.appendChild(document.createTextNode(config.label + (config.required ? ' *' : '')));
      var supplierControls = document.createElement('div');
      supplierControls.className = 'db-supplier-select-controls';
      input = document.createElement('select');
      input.name = config.name;
      input.required = Boolean(config.required);
      var supplierPlaceholder = document.createElement('option');
      supplierPlaceholder.value = '';
      supplierPlaceholder.textContent = '— Select Supplier —';
      input.appendChild(supplierPlaceholder);
      var activeSuppliers = data.suppliers.filter(function (supplier) { return supplier.status === 'Active'; });
      activeSuppliers.forEach(function (supplier) {
        var option = document.createElement('option');
        option.value = supplier.name;
        option.textContent = supplier.name + (supplier.mobile ? ' - ' + supplier.mobile : '');
        input.appendChild(option);
      });
      if (record && record.supplierName && !activeSuppliers.some(function (supplier) {
        return supplier.name === record.supplierName;
      })) {
        var savedSupplier = document.createElement('option');
        savedSupplier.value = record.supplierName;
        savedSupplier.textContent = record.supplierName;
        input.appendChild(savedSupplier);
      }
      var addSupplierButton = document.createElement('button');
      addSupplierButton.type = 'button';
      addSupplierButton.className = 'db-supplier-quick-add';
      addSupplierButton.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i> Add New Supplier';
      addSupplierButton.addEventListener('click', openQuickSupplierDialog);
      supplierControls.appendChild(input);
      supplierControls.appendChild(addSupplierButton);
      supplierField.appendChild(supplierControls);
      parent.appendChild(supplierField);
      return;
    } else if (config.type === 'select' || config.type === 'customer') {
      input = document.createElement('select');
      var placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = config.type === 'customer' ? 'Select a customer' :
        config.name === 'paymentCategory' ? 'Select category' :
          config.name === 'paymentMode' ? 'Select payment mode' :
            currentType === 'report-header' && config.name === 'name'
              ? '— Select —' : 'Select status';
      input.appendChild(placeholder);
      var options = config.type === 'customer' ? data.customers.map(function (customer) {
        return { value: String(customer.id), label: customer.name + (customer.phone ? ' · ' + customer.phone : '') };
      }) : config.options.map(function (option) { return { value: option, label: option }; });
      options.forEach(function (option) {
        var choice = document.createElement('option');
        choice.value = option.value;
        choice.textContent = option.label;
        input.appendChild(choice);
      });
      if (config.value !== undefined) input.value = config.value;
    } else if (config.type === 'calculated') {
      input = document.createElement('input');
      input.type = 'text';
      input.readOnly = true;
      input.value = '0.00';
      input.className = 'db-calculated-field';
    } else if (config.type === 'readonly') {
      input = document.createElement('input');
      input.type = 'text';
      input.readOnly = true;
      input.value = config.value || '';
      input.className = 'db-calculated-field';
    } else if (config.type === 'textarea') {
      input = document.createElement('textarea');
      input.rows = 3;
      if (config.maxLength) input.maxLength = config.maxLength;
      if (config.placeholder) input.placeholder = config.placeholder;
    } else {
      input = document.createElement('input');
      input.type = config.type;
      if (config.maxLength) input.maxLength = config.maxLength;
      if (config.min !== undefined) input.min = String(config.min);
      if (config.max !== undefined) input.max = String(config.max);
      if (config.step) input.step = config.step;
      if (config.value !== undefined) input.value = config.value;
      if (config.placeholder) input.placeholder = config.placeholder;
      if (config.today) input.value = currentDateInputValue();
    }
    input.name = config.name;
    input.required = Boolean(config.required);
    label.appendChild(input);
    parent.appendChild(label);
  }

  function refreshPaymentModes(selectedMode) {
    var categorySelect = form.elements.paymentCategory;
    var modeSelect = form.elements.paymentMode;
    if (!categorySelect || !modeSelect) return;
    var modeOptions = {
      Cash: ['Cash'],
      Bank: ['Bank Transfer', 'Cheque'],
      Online: ['UPI', 'Card'],
      Offline: ['Cash', 'Cheque'],
      'Bank Transfer': ['Bank Transfer (NEFT/RTGS/IMPS)', 'Bank Transfer', 'Other'],
      Other: ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque']
    };
    var options = modeOptions[categorySelect.value] || [];
    modeSelect.replaceChildren();
    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = categorySelect.value ? 'Select payment mode' : 'Select category first';
    modeSelect.appendChild(placeholder);
    options.forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      modeSelect.appendChild(option);
    });
    modeSelect.value = options.includes(selectedMode) ? selectedMode : '';
  }

  function createFormSection(title, icon, className) {
    var section = document.createElement('section');
    section.className = 'db-purchase-form-section ' + className;
    var heading = document.createElement('h3');
    heading.innerHTML = '<i class="' + icon + '" aria-hidden="true"></i> ' + title;
    var sectionFields = document.createElement('div');
    sectionFields.className = 'db-purchase-form-fields';
    section.appendChild(heading);
    section.appendChild(sectionFields);
    fields.appendChild(section);
    return sectionFields;
  }

  function lineInput(type, value, field, options) {
    var input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    input.dataset.lineField = field;
    input.value = value === null || value === undefined ? '' : String(value);
    if (type === 'textarea') {
      input.rows = 2;
      input.placeholder = options.placeholder || '';
      input.maxLength = 4000;
    } else {
      input.type = type;
      if (type === 'text') input.maxLength = 150;
      input.min = options.min === undefined ? '0' : String(options.min);
      if (options.max !== undefined) input.max = String(options.max);
      input.step = options.step || '0.01';
      if (options.required) input.required = true;
      if (options.list) input.setAttribute('list', options.list);
      if (options.placeholder) input.placeholder = options.placeholder;
    }
    return input;
  }

  function editorLineTotals() {
    var subtotal = 0;
    var taxAmount = 0;
    fields.querySelectorAll('.db-line-item-row').forEach(function (row) {
      var quantity = Number(row.querySelector('[data-line-field="quantity"]').value);
      var rate = Number(row.querySelector('[data-line-field="unitRate"]').value);
      var gstField = row.querySelector('[data-line-field="gstPercent"]');
      var gstPercent = gstField ? Number(gstField.value || 0) : 0;
      if (!Number.isFinite(quantity) || !Number.isFinite(rate) || !Number.isFinite(gstPercent)) return;
      var base = Math.round(quantity * rate * 100) / 100;
      var tax = Math.round(base * gstPercent) / 100;
      subtotal += base;
      taxAmount += tax;
      row.querySelector('.db-line-item-amount').textContent = money(base);
      row.querySelector('.db-line-item-total').textContent = money(base + tax);
    });
    subtotal = Math.round(subtotal * 100) / 100;
    taxAmount = Math.round(taxAmount * 100) / 100;
    var discountInput = form.elements.discount;
    var discount = discountInput ? Number(discountInput.value || 0) : 0;
    var amount = Math.max(0, Math.round((subtotal + taxAmount - discount) * 100) / 100);
    var subtotalOutput = fields.querySelector('[data-line-summary="subtotal"]');
    var taxOutput = fields.querySelector('[data-line-summary="tax"]');
    var discountOutput = fields.querySelector('[data-line-summary="discount"]');
    var amountOutput = fields.querySelector('[data-line-summary="amount"]');
    if (subtotalOutput) subtotalOutput.textContent = money(subtotal);
    if (taxOutput) taxOutput.textContent = money(taxAmount);
    if (discountOutput) discountOutput.textContent = money(discount);
    if (amountOutput) amountOutput.textContent = money(amount);
    var paymentInput = form.elements.paidAmount || form.elements.advancePaid;
    var balanceOutput = fields.querySelector('[data-line-summary="balance"]');
    if (paymentInput && balanceOutput) {
      balanceOutput.textContent = money(Math.max(0, amount - Number(paymentInput.value || 0)));
    }
    var remainingInput = form.elements.remainingAmount;
    if (remainingInput) remainingInput.value = Math.max(0, amount - Number(paymentInput ? paymentInput.value : 0)).toFixed(2);
    return { subtotal: subtotal, taxAmount: taxAmount, discount: discount, amount: amount };
  }

  function readMeasurements(value) {
    if (!value) return {};
    try {
      var parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) {
      return { notes: value };
    }
  }

  function collectLineItems() {
    return Array.from(fields.querySelectorAll('.db-line-item-row')).map(function (row) {
      var gstField = row.querySelector('[data-line-field="gstPercent"]');
      var result = {
        itemName: row.querySelector('[data-line-field="itemName"]').value.trim(),
        quantity: Number(row.querySelector('[data-line-field="quantity"]').value),
        unitRate: Number(row.querySelector('[data-line-field="unitRate"]').value),
        gstPercent: gstField ? Number(gstField.value || 0) : 0
      };
      if (currentType === 'order') {
        var measurements = {};
        row.nextElementSibling.querySelectorAll('[data-measurement-field]').forEach(function (input) {
          if (input.value.trim()) measurements[input.dataset.measurementField] = input.value.trim();
        });
        result.measurements = JSON.stringify(measurements);
      }
      return result;
    });
  }

  function addLineItemRow(tableBody, type, item, index) {
    var orderType = type === 'order';
    var row = document.createElement('tr');
    row.className = 'db-line-item-row';
    makeCell(row, String(index + 1));

    var nameCell = document.createElement('td');
    var rateInput = lineInput('number', item.unitRate || 0, 'unitRate', { required: true });
    if (type === 'invoice' || type === 'purchase' || type === 'quotation') {
      var productSelect = document.createElement('select');
      productSelect.dataset.lineField = 'itemName';
      productSelect.required = true;
      var productPlaceholder = document.createElement('option');
      productPlaceholder.value = '';
      productPlaceholder.textContent = '— Select Product —';
      productSelect.appendChild(productPlaceholder);
      var selectedProduct = false;
      data.inventory.forEach(function (inventoryItem) {
        var option = document.createElement('option');
        option.value = inventoryItem.name;
        option.textContent = inventoryItem.name + ' (Stock: ' + inventoryItem.quantity + ' ' + inventoryItem.unit + ')';
        option.dataset.rate = String(type === 'invoice' || type === 'quotation' ?
          Number(inventoryItem.saleRate || 0) || Number(inventoryItem.unitCost || 0) :
          Number(inventoryItem.unitCost || 0));
        option.dataset.gst = String(Number(inventoryItem.gstPercent || 0));
        productSelect.appendChild(option);
        if (item.itemName && item.itemName === inventoryItem.name) selectedProduct = true;
      });
      if (item.itemName && !selectedProduct) {
        var savedProduct = document.createElement('option');
        savedProduct.value = item.itemName;
        savedProduct.textContent = item.itemName;
        savedProduct.dataset.rate = String(item.unitRate || 0);
        savedProduct.dataset.gst = String(item.gstPercent || 0);
        productSelect.appendChild(savedProduct);
      }
      var customProduct = document.createElement('option');
      customProduct.value = '__custom__';
      customProduct.textContent = 'Other product (enter manually)';
      productSelect.appendChild(customProduct);
      productSelect.value = item.itemName || '';
      productSelect.addEventListener('change', function () {
        if (productSelect.value === '__custom__') {
          var customInput = lineInput('text', '', 'itemName', {
            required: true,
            placeholder: 'Enter product name'
          });
          productSelect.replaceWith(customInput);
          customInput.focus();
          return;
        }
        var selectedOption = productSelect.options[productSelect.selectedIndex];
        if (selectedOption && selectedOption.value) {
          rateInput.value = selectedOption.dataset.rate || '0';
          var gstInput = row.querySelector('[data-line-field="gstPercent"]');
          if (gstInput) gstInput.value = selectedOption.dataset.gst || '0';
        }
        editorLineTotals();
      });
      nameCell.appendChild(productSelect);
    } else {
      nameCell.appendChild(lineInput('text', item.itemName, 'itemName', {
        required: true,
        list: 'transactionItemOptions',
        placeholder: orderType ? 'Garment name' : 'Product or service'
      }));
    }
    row.appendChild(nameCell);

    var quantityCell = document.createElement('td');
    quantityCell.appendChild(lineInput('number', item.quantity || 1, 'quantity', {
      min: '0.01',
      required: true
    }));
    row.appendChild(quantityCell);

    var rateCell = document.createElement('td');
    rateCell.appendChild(rateInput);
    row.appendChild(rateCell);

    if (!orderType) {
      var gstCell = document.createElement('td');
      gstCell.appendChild(lineInput('number', item.gstPercent || 0, 'gstPercent', { min: 0, max: 100 }));
      row.appendChild(gstCell);
    }

    var amountCell = document.createElement('td');
    amountCell.className = 'db-line-item-amount';
    row.appendChild(amountCell);

    var totalCell = document.createElement('td');
    totalCell.className = 'db-line-item-total';
    row.appendChild(totalCell);

    var actionCell = document.createElement('td');
    var removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'db-line-remove';
    removeButton.setAttribute('aria-label', 'Remove item ' + (index + 1));
    removeButton.innerHTML = '<i class="fa-solid fa-trash" aria-hidden="true"></i>';
    removeButton.addEventListener('click', function () {
      if (tableBody.querySelectorAll('.db-line-item-row').length === 1) {
        row.querySelector('[data-line-field="itemName"]').value = '';
        row.querySelector('[data-line-field="quantity"]').value = '1';
        row.querySelector('[data-line-field="unitRate"]').value = '0';
        var gst = row.querySelector('[data-line-field="gstPercent"]');
        if (gst) gst.value = '0';
        if (orderType && row.nextElementSibling) {
          var details = row.nextElementSibling.querySelector('[data-measurement-field="measurements"]');
          if (details) details.value = '';
        }
      } else {
        if (orderType && row.nextElementSibling && row.nextElementSibling.classList.contains('db-line-measurements')) {
          row.nextElementSibling.remove();
        }
        row.remove();
        renumberLineItems(tableBody);
      }
      editorLineTotals();
    });
    actionCell.appendChild(removeButton);
    row.appendChild(actionCell);
    tableBody.appendChild(row);

    if (orderType) {
      var detailRow = document.createElement('tr');
      detailRow.className = 'db-line-measurements';
      var detailCell = document.createElement('td');
      detailCell.colSpan = 7;
      var detailLabel = document.createElement('label');
      detailLabel.className = 'db-dialog-field';
      detailLabel.appendChild(document.createTextNode('Measurements and stitching notes'));
      var detailInput = document.createElement('textarea');
      detailInput.rows = 2;
      detailInput.maxLength = 4000;
      detailInput.placeholder = 'Height, chest, waist, stomach, shoulder, length, sleeve, collar style...';
      detailInput.dataset.measurementField = 'measurements';
      var savedMeasurements = readMeasurements(item.measurements);
      detailInput.value = savedMeasurements.measurements || savedMeasurements.notes || '';
      detailLabel.appendChild(detailInput);
      detailCell.appendChild(detailLabel);
      detailRow.appendChild(detailCell);
      tableBody.appendChild(detailRow);
    }

    row.querySelectorAll('input, select').forEach(function (input) {
      input.addEventListener('input', editorLineTotals);
    });
    var productOptions = document.getElementById('transactionItemOptions');
    if (!productOptions) {
      productOptions = document.createElement('datalist');
      productOptions.id = 'transactionItemOptions';
      data.inventory.forEach(function (inventoryItem) {
        var option = document.createElement('option');
        option.value = inventoryItem.name;
        productOptions.appendChild(option);
      });
      fields.appendChild(productOptions);
    }
  }

  function renumberLineItems(tableBody) {
    tableBody.querySelectorAll('.db-line-item-row').forEach(function (row, index) {
      row.cells[0].textContent = String(index + 1);
      row.querySelector('.db-line-remove').setAttribute('aria-label', 'Remove item ' + (index + 1));
    });
  }

  function renderLineItemEditor(type, existingItems, record) {
    var items = existingItems && existingItems.length ? existingItems : record ? [{
      itemName: record.itemName || 'Previously recorded amount',
      quantity: 1,
      unitRate: Number(record.amount || 0),
      gstPercent: 0,
      measurements: ''
    }] : [{ itemName: '', quantity: 1, unitRate: 0, gstPercent: 0, measurements: '' }];
    var section = document.createElement('section');
    section.className = 'db-dialog-line-editor';
    var heading = document.createElement('div');
    heading.className = 'db-line-editor-heading';
    var headingText = document.createElement('h3');
    headingText.textContent = type === 'order' ? 'Garment Items' : 'Items';
    heading.appendChild(headingText);
    var addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'db-secondary-button';
    addButton.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i> Add item';
    heading.appendChild(addButton);
    section.appendChild(heading);

    var scroll = document.createElement('div');
    scroll.className = 'db-line-items-scroll';
    var table = document.createElement('table');
    table.className = 'db-line-items-table';
    var header = document.createElement('thead');
    var headerRow = document.createElement('tr');
    ['#', type === 'order' ? 'Garment' : 'Product', 'Qty',
      type === 'invoice' || type === 'quotation' ? 'Sale Rate (₹)' : 'Rate (₹)']
      .concat(type === 'order' ? [] : ['GST %'])
      .concat(['Amount (₹)', 'Total (₹)', ''])
      .forEach(function (text) {
        var cell = document.createElement('th');
        cell.textContent = text;
        headerRow.appendChild(cell);
      });
    header.appendChild(headerRow);
    table.appendChild(header);
    var tableBody = document.createElement('tbody');
    table.appendChild(tableBody);
    scroll.appendChild(table);
    section.appendChild(scroll);
    if (type === 'purchase' || type === 'invoice' || type === 'quotation') {
      section.classList.add('db-purchase-items-section');
      section.setAttribute('aria-label', type === 'invoice' ? 'Sales bill items' :
        type === 'quotation' ? 'Quotation items' : 'Purchase items');
    }

    var summary = document.createElement('div');
    summary.className = 'db-line-summary';
    var summaryLines = [
      ['Sub total', 'subtotal'],
      ['GST', 'tax'],
      ['Discount', 'discount'],
      ['Net payable', 'amount']
    ];
    if (type !== 'quotation') {
      summaryLines.push([type === 'order' ? 'Advance balance' : 'Remaining', 'balance']);
    }
    summaryLines.forEach(function (entry) {
      var line = document.createElement('div');
      line.className = entry[1] === 'amount' ? 'db-line-summary-total' : '';
      var label = document.createElement('span');
      label.textContent = entry[0];
      var value = document.createElement('strong');
      value.dataset.lineSummary = entry[1];
      value.textContent = money(0);
      line.appendChild(label);
      line.appendChild(value);
      summary.appendChild(line);
    });
    section.appendChild(summary);
    fields.appendChild(section);

    items.forEach(function (item, index) {
      addLineItemRow(tableBody, type, item, index);
    });
    addButton.addEventListener('click', function () {
      addLineItemRow(tableBody, type, { itemName: '', quantity: 1, unitRate: 0, gstPercent: 0 }, tableBody.querySelectorAll('.db-line-item-row').length);
      editorLineTotals();
    });
    addButton.setAttribute('aria-label', 'Add item to ' + type + ' transaction');
    fields.querySelectorAll('[name="discount"], [name="paidAmount"], [name="advancePaid"]')
      .forEach(function (input) { input.addEventListener('input', editorLineTotals); });
    editorLineTotals();
  }

  function openCreate(type) {
    var config = configs[type];
    if (!config) return;
    editingId = null;
    if (['order', 'invoice', 'quotation'].includes(type) && !data.customers.length) {
      showToast('Add a customer before creating an order, sales bill, or quotation.');
      currentType = 'customer';
      showForm(configs.customer);
      return;
    }
    if (type === 'report-header') {
      config = Object.assign({}, config, {
        fields: config.fields.map(function (field) {
          return field.name === 'name' ? Object.assign({}, field, {
            options: ['Invoice', 'Quotation']
          }) : field;
        })
      });
    }
    currentType = type;
    showForm(config, null);
    if (type === 'report-header') {
      form.elements.name.addEventListener('change', function () {
        var selectedName = form.elements.name.value;
        var header = data.reportHeaders.find(function (item) {
          return item.name === selectedName;
        });
        editingId = header ? header.id : null;
        document.getElementById('dialogTitle').textContent =
          header ? 'Edit Report Header' : 'Add New Report Header';
        document.getElementById('saveRecord').textContent =
          saveButtonLabel('report-header', Boolean(header));
        form.elements.status.value = header ? header.status : 'Active';
        form.elements.termsConditions.value = header ? header.termsConditions || '' : '';
        form.elements.bankDetails.value = header ? header.bankDetails || '' : '';
        form.elements.signature.value = header ? header.signature || '' : '';
      });
    }
  }

  function openQuickSupplierDialog() {
    var quickForm = document.getElementById('quickSupplierForm');
    quickForm.reset();
    document.getElementById('quickSupplierError').textContent = '';
    document.getElementById('quickSupplierDialog').showModal();
  }

  function openEdit(type, record) {
    editingId = record.id;
    currentType = type;
    showForm(configs[type], record);
    var titles = {
      customer: 'Update customer',
      supplier: 'Update Supplier',
      inventory: 'Update inventory item',
      order: 'Update Tailoring Order',
      invoice: 'Update Sales Bill',
      purchase: 'Update Purchase Entry',
      quotation: 'Update Quotation',
      'report-header': 'Edit Report Header'
    };
    document.getElementById('dialogTitle').textContent = titles[type] || 'Update record';
    document.getElementById('saveRecord').textContent = saveButtonLabel(type, true);
    var values = type === 'customer' ? {
      name: record.name, phone: record.phone, email: record.email
    } : type === 'supplier' ? {
      name: record.name, status: record.status, mobile: record.mobile,
      email: record.email, gstNumber: record.gstNumber
    } : type === 'inventory' ? {
      name: record.name, category: record.category, quantity: record.quantity,
      unit: record.unit, reorderLevel: record.reorderLevel, unitCost: record.unitCost,
      saleRate: record.saleRate, gstPercent: record.gstPercent
    } : type === 'order' ? {
      customerId: record.customerId,
      orderDate: record.orderDate,
      dueDate: record.dueDate,
      advancePaid: record.advancePaid,
      notes: record.notes,
      status: record.status
    } : type === 'invoice' ? {
      customerId: record.customerId,
      billDate: record.billDate || record.issuedDate,
      invoiceNumber: record.invoiceNumber,
      dueDate: record.dueDate,
      discount: record.discount,
      paidAmount: record.paidAmount,
      remainingAmount: Math.max(0, Number(record.amount || 0) - Number(record.paidAmount || 0)).toFixed(2),
      paymentCategory: record.paymentCategory,
      paymentMode: record.paymentMode,
      paymentDate: record.paymentDate,
      notes: record.notes
    } : type === 'purchase' ? {
      supplierName: record.supplierName,
      invoiceNumber: record.invoiceNumber,
      purchaseDate: record.purchaseDate,
      discount: record.discount,
      paidAmount: record.paidAmount,
      paymentCategory: record.paymentCategory,
      paymentMode: record.paymentMode,
      paymentDate: record.paymentDate,
      notes: record.notes
    } : type === 'quotation' ? {
      customerId: record.customerId,
      quoteNumber: record.quoteNumber,
      quoteDate: record.quotedDate,
      validUntil: record.validUntil,
      discount: record.discount,
      status: record.status,
      notes: record.notes
    } : type === 'report-header' ? {
      name: record.name,
      status: record.status,
      termsConditions: record.termsConditions,
      bankDetails: record.bankDetails,
      signature: record.signature
    } : {};
    if (type === 'invoice' && values.paymentCategory) {
      var categorySelect = form.elements.paymentCategory;
      var hasCategory = Array.from(categorySelect.options).some(function (option) {
        return option.value === values.paymentCategory;
      });
      if (!hasCategory) {
        var legacyCategory = document.createElement('option');
        legacyCategory.value = values.paymentCategory;
        legacyCategory.textContent = values.paymentCategory;
        categorySelect.appendChild(legacyCategory);
      }
    }
    Object.keys(values).forEach(function (name) {
      var input = form.elements[name];
      if (input) input.value = values[name] === null || values[name] === undefined ? '' : values[name];
    });
    if (type === 'purchase' || type === 'invoice') refreshPaymentModes(values.paymentMode);
    editorLineTotals();
  }

  function showForm(config, record) {
    editingId = editingId || null;
    document.getElementById('dialogTitle').textContent = config.title;
    document.getElementById('saveRecord').textContent = saveButtonLabel(currentType, false);
    formError.textContent = '';
    fields.replaceChildren();
    var lineItemTypes = ['order', 'invoice', 'purchase', 'quotation'];
    var transactionTypes = lineItemTypes.concat(['report-header']);
    dialog.classList.toggle('db-transaction-dialog', transactionTypes.includes(currentType));
    dialog.classList.toggle('db-fullscreen-transaction', transactionTypes.includes(currentType));
    dialog.classList.toggle('db-supplier-dialog', currentType === 'supplier');
    if (currentType === 'purchase' || currentType === 'invoice') {
      var isInvoice = currentType === 'invoice';
      var detailsFields = createFormSection(
        isInvoice ? 'Bill Details' : 'Purchase Details',
        'fa-solid fa-circle-info',
        isInvoice ? 'invoice-details-section' : 'purchase-details-section'
      );
      var paymentFields = null;
      config.fields.forEach(function (field) {
        if (field.section === (isInvoice ? 'invoice-details' : 'purchase-details')) {
          addField(field, detailsFields, record);
        }
      });
      renderLineItemEditor(currentType, record && record.items, record);
      paymentFields = createFormSection(
        'Payment Details', 'fa-solid fa-money-bill-wave',
        isInvoice ? 'invoice-payment-section' : 'purchase-payment-section'
      );
      config.fields.forEach(function (field) {
        if (field.section === (isInvoice ? 'invoice-payment' : 'purchase-payment')) {
          addField(field, paymentFields, record);
        }
      });
      form.elements.paymentCategory.addEventListener('change', function () {
        refreshPaymentModes('');
      });
      refreshPaymentModes(record && record.paymentMode || '');
      editorLineTotals();
    } else if (currentType === 'order' || currentType === 'quotation') {
      var isQuotation = currentType === 'quotation';
      var transactionDetails = createFormSection(
        isQuotation ? 'Quotation Details' : 'Order Details',
        'fa-solid fa-circle-info',
        isQuotation ? 'quotation-details-section' : 'order-details-section'
      );
      config.fields.forEach(function (field) {
        addField(field, transactionDetails, record);
      });
      renderLineItemEditor(currentType, record && record.items, record);
      editorLineTotals();
    } else if (currentType === 'report-header') {
      var reportHeaderFields = createFormSection(
        'Report Header Details', 'fa-solid fa-file-contract', 'report-header-details-section'
      );
      config.fields.forEach(function (field) {
        addField(field, reportHeaderFields, record);
      });
    } else {
      config.fields.forEach(function (field) { addField(field, fields, record); });
      if (lineItemTypes.includes(currentType)) {
        renderLineItemEditor(currentType, record && record.items, record);
      }
    }
    var closeButton = document.getElementById('closeDialog');
    closeButton.textContent = transactionTypes.includes(currentType) ? 'Back to list' : '×';
    closeButton.setAttribute('aria-label', transactionTypes.includes(currentType) ? 'Back to list' : 'Close');
    document.getElementById('saveRecord').textContent = saveButtonLabel(currentType, false);
    dialog.showModal();
  }

  function closeDialog() {
    dialog.close();
    form.reset();
    formError.textContent = '';
    fields.replaceChildren();
    dialog.classList.remove('db-transaction-dialog', 'db-supplier-dialog');
    dialog.classList.remove('db-fullscreen-transaction');
    document.getElementById('closeDialog').textContent = '×';
    document.getElementById('closeDialog').setAttribute('aria-label', 'Close');
    editingId = null;
  }

  function appendDocumentLine(parent, label, value) {
    if (value === null || value === undefined || value === '') return;
    var line = document.createElement('p');
    var labelNode = document.createElement('strong');
    labelNode.textContent = label + ': ';
    line.appendChild(labelNode);
    line.appendChild(document.createTextNode(String(value)));
    parent.appendChild(line);
  }

  function openDocumentPreview(type, record, printAfterOpen) {
    var isInvoice = type === 'invoice';
    var isPurchase = type === 'purchase';
    var isQuotation = type === 'quotation';
    var documentType = isInvoice ? 'Sales Bill' : isPurchase ? 'Purchase Entry' :
      isQuotation ? 'Quotation' : 'Tailoring Order';
    var documentNumber = isInvoice || isPurchase ? record.invoiceNumber :
      isQuotation ? record.quoteNumber : record.orderNumber;
    var heading = documentType + ' ' + (documentNumber || '');
    document.getElementById('billDialogTitle').textContent = heading;
    var preview = document.getElementById('billPreview');
    preview.replaceChildren();

    var shopName = document.createElement('h1');
    shopName.textContent = 'Shree Swami Samarth Tailoring';
    preview.appendChild(shopName);
    var documentHeading = document.createElement('h2');
    documentHeading.textContent = documentType;
    preview.appendChild(documentHeading);

    var details = document.createElement('div');
    details.className = 'db-print-details';
    appendDocumentLine(details, isQuotation ? 'Quotation No.' : isInvoice ? 'Bill No.' :
      isPurchase ? 'Supplier Invoice No.' : 'Order No.', documentNumber);
    appendDocumentLine(details, isPurchase ? 'Supplier' : 'Customer',
      isPurchase ? record.supplierName : record.customerName);
    if (!isPurchase) appendDocumentLine(details, 'Mobile', record.customerPhone);
    appendDocumentLine(details, 'Date', displayDate(isInvoice ? record.billDate || record.issuedDate :
      isPurchase ? record.purchaseDate : isQuotation ? record.quotedDate : record.orderDate));
    if (!isPurchase) {
      appendDocumentLine(details, isInvoice ? 'Due date' : isQuotation ? 'Valid until' : 'Delivery date',
        displayDate(isInvoice ? record.dueDate : isQuotation ? record.validUntil : record.dueDate));
    }
    if (isInvoice || isPurchase) {
      appendDocumentLine(details, 'Payment category', record.paymentCategory);
      appendDocumentLine(details, 'Payment mode', record.paymentMode);
      appendDocumentLine(details, 'Payment date', displayDate(record.paymentDate));
    }
    appendDocumentLine(details, 'Status', record.status);
    preview.appendChild(details);

    var items = Array.isArray(record.items) && record.items.length ? record.items : [{
      itemName: record.itemName || 'Previously recorded amount',
      quantity: 1,
      unitRate: Number(record.subtotal || record.amount || 0),
      gstPercent: 0,
      taxAmount: 0,
      lineTotal: Number(record.amount || 0)
    }];
    var table = document.createElement('table');
    table.className = 'db-print-items';
    var head = document.createElement('thead');
    var headRow = document.createElement('tr');
    ['#', 'Item / Garment', 'Qty', 'Rate', 'GST %', 'Amount'].forEach(function (label) {
      var cell = document.createElement('th');
      cell.textContent = label;
      headRow.appendChild(cell);
    });
    head.appendChild(headRow);
    table.appendChild(head);
    var body = document.createElement('tbody');
    items.forEach(function (item, index) {
      var quantity = Number(item.quantity) || 0;
      var rate = Number(item.unitRate) || 0;
      var baseAmount = item.baseAmount === null || item.baseAmount === undefined
        ? quantity * rate
        : Number(item.baseAmount);
      var taxAmount = item.taxAmount === null || item.taxAmount === undefined
        ? baseAmount * Number(item.gstPercent || 0) / 100
        : Number(item.taxAmount);
      var lineTotal = item.lineTotal === null || item.lineTotal === undefined ||
        (Number(item.lineTotal) === 0 && baseAmount + taxAmount > 0)
        ? baseAmount + taxAmount
        : Number(item.lineTotal);
      var row = document.createElement('tr');
      [String(index + 1), item.itemName, String(item.quantity),
        money(item.unitRate), String(item.gstPercent || 0) + '%', money(lineTotal)]
        .forEach(function (value) {
          var cell = document.createElement('td');
          cell.textContent = value;
          row.appendChild(cell);
        });
      body.appendChild(row);
      if (type === 'order' && item.measurements) {
        var measurementRow = document.createElement('tr');
        var measurementCell = document.createElement('td');
        measurementCell.colSpan = 6;
        var measurementData = readMeasurements(item.measurements);
        measurementCell.textContent = 'Measurements: ' +
          (measurementData.measurements || measurementData.notes || item.measurements);
        measurementRow.appendChild(measurementCell);
        body.appendChild(measurementRow);
      }
    });
    table.appendChild(body);
    preview.appendChild(table);

    var totals = document.createElement('div');
    totals.className = 'db-print-totals';
    appendDocumentLine(totals, 'Sub total', money(record.subtotal || record.amount));
    appendDocumentLine(totals, 'GST', money(record.taxAmount || 0));
    appendDocumentLine(totals, 'Discount', money(record.discount || 0));
    appendDocumentLine(totals, 'Net payable', money(record.amount));
    if (isInvoice || isPurchase) {
      appendDocumentLine(totals, 'Paid', money(record.paidAmount || 0));
      appendDocumentLine(totals, 'Remaining', money(Math.max(0, Number(record.amount) - Number(record.paidAmount || 0))));
    } else if (type === 'order') {
      appendDocumentLine(totals, 'Advance paid', money(record.advancePaid || 0));
      appendDocumentLine(totals, 'Remaining', money(Math.max(0, Number(record.amount) - Number(record.advancePaid || 0))));
    }
    preview.appendChild(totals);

    var documentNotes = document.createElement('p');
    documentNotes.className = 'db-print-notes';
    documentNotes.textContent = record.notes || '';
    if (record.notes) preview.appendChild(documentNotes);

    var headerType = isQuotation ? 'Quotation' : isInvoice ? 'Invoice' : '';
    var reportHeader = headerType && data.reportHeaders.find(function (item) {
      return item.name === headerType && item.status === 'Active';
    });
    if (reportHeader) {
      [['Terms and conditions', reportHeader.termsConditions],
        ['Bank details', reportHeader.bankDetails],
        ['Signature', reportHeader.signature]].forEach(function (entry) {
        if (!entry[1]) return;
        var block = document.createElement('section');
        var blockTitle = document.createElement('h3');
        blockTitle.textContent = entry[0];
        var blockText = document.createElement('p');
        blockText.textContent = entry[1];
        block.appendChild(blockTitle);
        block.appendChild(blockText);
        preview.appendChild(block);
      });
    }

    var billDialog = document.getElementById('billDialog');
    if (!billDialog.open) billDialog.showModal();
    if (printAfterOpen) printDocument();
  }

  function printDocument() {
    document.body.classList.add('db-printing');
    window.print();
  }

  function navigateToPage(pageName) {
    if (!names[pageName]) return;
    if (window.location.hash === '#' + pageName) {
      showPage(pageName);
      return;
    }
    window.location.hash = pageName;
  }

  document.querySelectorAll('[data-page]').forEach(function (link) {
    link.addEventListener('click', function () { navigateToPage(link.getAttribute('data-page')); });
  });
  document.querySelectorAll('.db-nav-section-toggle').forEach(function (toggle) {
    toggle.addEventListener('click', function () {
      var selectedSection = toggle.closest('.db-nav-section-block');
      var willOpen = !selectedSection.classList.contains('is-open');

      document.querySelectorAll('.db-nav-section-block').forEach(function (section) {
        section.classList.remove('is-open');
        var sectionToggle = section.querySelector('.db-nav-section-toggle');
        if (sectionToggle) sectionToggle.setAttribute('aria-expanded', 'false');
      });

      if (willOpen) {
        selectedSection.classList.add('is-open');
        toggle.setAttribute('aria-expanded', 'true');
      }
    });
  });
  document.querySelector('.db-brand').addEventListener('click', function (event) {
    event.preventDefault();
    navigateToPage('overview');
  });
  document.querySelectorAll('[data-page-link]').forEach(function (link) {
    link.addEventListener('click', function () { navigateToPage(link.getAttribute('data-page-link')); });
  });
  document.getElementById('stockReportFilters').addEventListener('submit', function (event) {
    event.preventDefault();
    reportTableState.stock.page = 1;
    renderStockReport();
  });
  document.getElementById('stockReportCategory').addEventListener('change', function () {
    populateStockProductOptions(false);
  });
  document.getElementById('resetStockReport').addEventListener('click', function () {
    document.getElementById('stockReportCategory').value = '';
    populateStockProductOptions(false);
    document.getElementById('stockReportSearch').value = '';
    reportTableState.stock.page = 1;
    renderStockReport();
  });
  document.getElementById('stockReportSearch').addEventListener('input', function () {
    reportTableState.stock.page = 1;
    renderStockReport();
  });
  document.getElementById('stockReportPageSize').addEventListener('change', function () {
    reportTableState.stock.pageSize = Number(this.value);
    reportTableState.stock.page = 1;
    renderStockReport();
  });
  document.getElementById('stockReportPrevious').addEventListener('click', function () {
    reportTableState.stock.page -= 1;
    renderStockReport();
  });
  document.getElementById('stockReportNext').addEventListener('click', function () {
    reportTableState.stock.page += 1;
    renderStockReport();
  });
  document.getElementById('salesReportFilters').addEventListener('submit', function (event) {
    event.preventDefault();
    reportTableState.sales.page = 1;
    renderSalesReport();
  });
  document.getElementById('resetSalesReport').addEventListener('click', function () {
    var today = currentDateInputValue();
    document.getElementById('salesReportFrom').value = today;
    document.getElementById('salesReportTo').value = today;
    document.getElementById('salesReportSearch').value = '';
    reportTableState.sales.page = 1;
    renderSalesReport();
  });
  document.getElementById('salesReportSearch').addEventListener('input', function () {
    reportTableState.sales.page = 1;
    renderSalesReport();
  });
  document.getElementById('salesReportPageSize').addEventListener('change', function () {
    reportTableState.sales.pageSize = Number(this.value);
    reportTableState.sales.page = 1;
    renderSalesReport();
  });
  document.getElementById('salesReportPrevious').addEventListener('click', function () {
    reportTableState.sales.page -= 1;
    renderSalesReport();
  });
  document.getElementById('salesReportNext').addEventListener('click', function () {
    reportTableState.sales.page += 1;
    renderSalesReport();
  });
  document.getElementById('invoiceSearch').addEventListener('input', function () {
    invoiceTableState.query = this.value;
    invoiceTableState.page = 1;
    renderInvoices();
  });
  document.getElementById('invoicePageSize').addEventListener('change', function () {
    setInvoicePageSize(this.value);
  });
  document.getElementById('invoicePrevious').addEventListener('click', function () {
    invoiceTableState.page -= 1;
    renderInvoices();
  });
  document.getElementById('invoiceNext').addEventListener('click', function () {
    invoiceTableState.page += 1;
    renderInvoices();
  });
  document.querySelectorAll('[data-print-report]').forEach(function (button) {
    button.addEventListener('click', function () { window.print(); });
  });
  window.addEventListener('hashchange', function () {
    showPage(window.location.hash.slice(1));
  });
  document.querySelectorAll('[data-table-search]').forEach(function (input) {
    input.addEventListener('input', applySearches);
  });
  document.querySelectorAll('[data-toast]').forEach(function (button) {
    button.addEventListener('click', function () { showToast(button.getAttribute('data-toast')); });
  });
  document.querySelectorAll('[data-create]').forEach(function (button) {
    button.addEventListener('click', function () { openCreate(button.getAttribute('data-create')); });
  });
  document.getElementById('menuButton').addEventListener('click', function () {
    var sidebar = document.getElementById('sidebar');
    var isOpen = sidebar.classList.toggle('open');
    this.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  document.getElementById('logoutButton').addEventListener('click', function () {
    fetch('/api/logout', { method: 'POST' }).then(function (response) {
      if (!response.ok) throw new Error('Sign-out request was rejected.');
      window.location.href = '/';
    }).catch(function (error) {
      console.error('Sign-out request failed:', error);
      showToast('Sign out failed. Please try again.');
    });
  });
  document.getElementById('downloadBackup').addEventListener('click', function () {
    document.getElementById('backupError').textContent = '';
    document.getElementById('backupDialog').showModal();
  });
  document.getElementById('closeBackupDialog').addEventListener('click', function () {
    document.getElementById('backupDialog').close();
  });
  document.getElementById('cancelBackup').addEventListener('click', function () {
    document.getElementById('backupDialog').close();
  });
  document.getElementById('confirmBackupDownload').addEventListener('click', function () {
    var button = this;
    var backupError = document.getElementById('backupError');
    button.disabled = true;
    backupError.textContent = '';
    fetch('/api/backup').then(function (response) {
      if (!response.ok) {
        return response.json().then(function (result) {
          throw new Error(result.error || 'Could not create the database backup.');
        });
      }
      var contentType = response.headers.get('Content-Type') || '';
      if (!/application\/sql|text\/plain/i.test(contentType)) {
        throw new Error('The server returned an invalid backup file.');
      }
      var disposition = response.headers.get('Content-Disposition') || '';
      var match = disposition.match(/filename="?([^";]+)"?/i);
      var filename = match ? match[1] : 'tailoring-erp-backup.sql';
      filename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      return response.blob().then(function (blob) {
        return { blob: blob, filename: filename };
      });
    }).then(function (result) {
      var url = URL.createObjectURL(result.blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      document.getElementById('backupDialog').close();
      showToast('Database backup downloaded.');
    }).catch(function (error) {
      console.error('Could not download database backup:', error);
      backupError.textContent = error.message || 'Could not create the database backup.';
    }).finally(function () {
      button.disabled = false;
    });
  });
  document.getElementById('closeDialog').addEventListener('click', closeDialog);
  document.getElementById('cancelDialog').addEventListener('click', closeDialog);
  document.getElementById('closeQuickSupplierDialog').addEventListener('click', function () {
    document.getElementById('quickSupplierDialog').close();
  });
  document.getElementById('cancelQuickSupplier').addEventListener('click', function () {
    document.getElementById('quickSupplierDialog').close();
  });
  document.getElementById('quickSupplierForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var quickForm = this;
    var quickError = document.getElementById('quickSupplierError');
    var saveButton = document.getElementById('saveQuickSupplier');
    var supplierValues = Object.fromEntries(new FormData(quickForm).entries());
    supplierValues.status = 'Active';
    quickError.textContent = '';
    saveButton.disabled = true;
    fetch('/api/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(supplierValues)
    }).then(function (response) {
      return response.json().then(function (result) {
        if (!response.ok) throw new Error(result.error || 'Could not save this supplier.');
        return result;
      });
    }).then(function (result) {
      document.getElementById('quickSupplierDialog').close();
      quickForm.reset();
      return loadData().then(function () {
        var supplier = data.suppliers.find(function (item) { return Number(item.id) === Number(result.id); });
        if (!supplier) throw new Error('Supplier was saved, but could not be loaded. Refresh and try again.');
        var supplierSelect = form.elements.supplierName;
        var option = document.createElement('option');
        option.value = supplier.name;
        option.textContent = supplier.name + (supplier.mobile ? ' - ' + supplier.mobile : '');
        supplierSelect.appendChild(option);
        supplierSelect.value = supplier.name;
        showToast('Supplier saved successfully.', 'success');
      }).catch(function (error) {
        console.error('Supplier saved, but supplier list could not refresh:', error);
        showToast('Supplier saved successfully. Reload the page to select it.', 'success');
      });
    }).catch(function (error) {
      console.error('Could not save quick supplier:', error);
      quickError.textContent = error.message || 'Could not save this supplier.';
    }).finally(function () {
      saveButton.disabled = false;
    });
  });
  document.getElementById('closeBill').addEventListener('click', function () {
    document.getElementById('billDialog').close();
  });
  document.getElementById('printBill').addEventListener('click', printDocument);
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('db-printing');
  });
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var config = configs[currentType];
    var values = Object.fromEntries(new FormData(form).entries());
    if (values.customerId) values.customerId = Number(values.customerId);
    ['discount', 'paidAmount', 'advancePaid', 'quantity', 'reorderLevel', 'unitCost'].forEach(function (key) {
      if (values[key] !== undefined) values[key] = Number(values[key]);
    });
    delete values.remainingAmount;
    var transactionTypes = ['order', 'invoice', 'purchase', 'quotation'];
    if (transactionTypes.includes(currentType)) {
      var totals = editorLineTotals();
      values.items = collectLineItems();
      values.subtotal = totals.subtotal;
      values.taxAmount = totals.taxAmount;
      values.amount = totals.amount;
    }
    var button = document.getElementById('saveRecord');
    button.disabled = true;
    button.textContent = 'Saving…';
    formError.textContent = '';
    var isUpdate = editingId !== null;
    fetch(isUpdate ? config.endpoint + '/' + editingId : config.endpoint, {
      method: isUpdate ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values)
    }).then(function (response) {
      return response.json().then(function (result) {
        if (!response.ok) throw new Error(result.error || 'Could not save this record.');
        return result;
      });
    }).then(function () {
      closeDialog();
      var successLabels = {
        order: 'Tailoring order',
        invoice: 'Sales bill',
        purchase: 'Purchase entry',
        quotation: 'Quotation',
        'report-header': 'Report header'
      };
      var successLabel = successLabels[currentType];
      showToast(successLabel ? successLabel + (isUpdate ? ' updated' : ' created') + ' successfully.' :
        isUpdate ? 'Record updated successfully.' :
          config.title.replace(/^(Add|Create|New) /, '') + ' saved successfully.', 'success');
      return loadData().catch(function (error) {
        console.error('Record saved, but dashboard data could not refresh:', error);
        showToast('Saved successfully, but the list could not refresh. Reload to see the latest data.');
      });
    }).catch(function (error) {
      console.error('Could not save dashboard record:', error);
      formError.textContent = error.message || 'Could not save this record.';
    }).finally(function () {
      button.disabled = false;
      button.textContent = saveButtonLabel(currentType, isUpdate);
    });
  });

  var today = currentDateInputValue();
  document.getElementById('salesReportFrom').value = today;
  document.getElementById('salesReportTo').value = today;
  loadData().catch(function (error) {
    console.error('Could not load dashboard data:', error);
    showToast('Could not load business data from MySQL.');
  });
  showPage(window.location.hash.slice(1) || 'overview');
})();
