const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const nodemailer = require('nodemailer');
const bodyParser = require('body-parser');
const jwt = require('jsonwebtoken');
const session = require('express-session');
const flash = require('express-flash');
const exphbs = require('express-handlebars');
const methodOverride = require('method-override');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const moment = require('moment');
const multer = require('multer');
const path = require('path');
const { sumBy } = require('lodash');

const app = express();
app.use(express.static('public'));
const uploadsPath = path.join(__dirname, 'uploads');
app.use('/uploads', express.static(uploadsPath));

app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(methodOverride('_method'));
app.use(session({
    secret: 'your_secret_key',
    resave: false,
    saveUninitialized: true
}));
app.use(flash());
app.engine('handlebars', exphbs.engine());
app.set('view engine', 'handlebars');

const storage = multer.diskStorage({
    destination: function(req, file, cb) {
        cb(null, 'uploads/');
    },
    filename: function(req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
        cb(null, file.fieldname + '-' + uniqueSuffix + '.' + file.originalname.split('.').pop());
    },
});
const upload = multer({ storage });

mongoose.connect('mongodb://127.0.0.1/pos_app', { useNewUrlParser: true, useUnifiedTopology: true })
    .then(() => {
        console.log('Connected to MongoDB');
    })
    .catch((error) => {
        console.error('Failed to connect to MongoDB', error);
    });

const userSchema = new mongoose.Schema({
    username: String,
    email: String,
    password: String,
    fullName: String,
    profilePicture: { type: String, default: "default-avatar.png" },
    isAccountLocked: { type: Boolean, default: false },
    isFirstLogin: { type: Boolean, default: true },
});
const User = mongoose.model('User', userSchema);

const productSchema = new mongoose.Schema({
    barcode: String,
    name: String,
    importPrice: Number,
    retailPrice: Number,
    category: String,
    createdAt: { type: Date, default: Date.now },
});
const Product = mongoose.model('Product', productSchema);

const customerSchema = new mongoose.Schema({
    phone: String,
    name: String,
    address: String,
});
const Customer = mongoose.model('Customer', customerSchema);

const orderSchema = new mongoose.Schema({
    products: [{ product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' }, quantity: { type: Number, default: 1 } }],
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
    saler: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    totalAmount: Number,
    amountPaid: Number,
    changeAmount: Number,
    purchaseDate: { type: Date, default: Date.now },
});
const Order = mongoose.model('Order', orderSchema);

function authenticateAdmin(req, res, next) {
    const token = req.session.token;
    try {
        const { username } = jwt.verify(token, 'your_secret_key');
        if (username !== 'admin') {
            req.flash('error', 'Access denied');
            return res.redirect('/login');
        }
        next();
    } catch (error) {
        req.flash('error', 'Invalid token');
        return res.redirect('/login');
    }
}

function authenticateSaler(req, res, next) {
    const token = req.session.token;
    try {
        const { username } = jwt.verify(token, 'your_secret_key');
        if (username === 'admin') {
            req.flash('error', 'Access denied');
            return res.redirect('/login');
        }
        next();
    } catch (error) {
        req.flash('error', 'Invalid token');
        return res.redirect('/login');
    }
}

function requireLogin(req, res, next) {
    if (req.session.token && req.session.user) {
        next();
    } else {
        res.redirect('/login');
    }
}
const checkPath = (req, res, next) => {
    if (req.path !== '/login') {
        requireLogin(req, res, next);
    } else {
        next();
    }
};

app.get('/register', (req, res) => {
    const user = req.session.user;
    res.render('register', { user, flash: req.flash() });
});

app.post('/register', authenticateAdmin, async(req, res) => {
    try {
        const { fullName, email } = req.body;
        const username = email.split("@")[0];
        const password = email.split("@")[0];
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            req.flash('error', 'Email already exists');
            return res.redirect('/register');
        }
        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = new User({ fullName, username, email, password: hashedPassword });
        await newUser.save();
        const token = jwt.sign({ email }, 'your_secret_key', { expiresIn: '5m' });
        const loginLink = `http://localhost:3000/change-password?token=${token}`;
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: 'abcxyz02016002@gmail.com',
                pass: 'eoid ksem gmgo udkm',

            },
        });
        const mailOptions = {
            from: 'Admin <admin@gmail.com>',
            to: email,
            subject: 'Account Registration',
            html: `
            <p>Your account has been successfully registered.</p>
            <ul>
                <li>username: ${username}</li>
                <li>Gmail Address: ${email}</li>
            </ul>
            <p>Please click the following link to login:</p>
            <a href="${loginLink}">${loginLink}</a>
        `,
        };

        transporter.sendMail(mailOptions, (error, info) => {
            if (error) {
                console.error('Failed to send email', error);
            } else {
                console.log('Email sent', info.response);
            }
        });
        req.flash('success', 'User registered successfully');
        return res.redirect('/register');
    } catch (error) {
        console.error('Registration failed', error);
        req.flash('error', 'Registration failed');
        return res.redirect('/register');
    }
});

app.post('/resend-token', async(req, res) => {
    try {
        const { email } = req.body;
        const user = await User.findOne({ email });
        if (!user) {
            req.flash('error', 'Registration failed');
            return res.redirect(req.get('referer'));
        }
        const token = jwt.sign({ email }, 'your_secret_key', { expiresIn: '5m' });
        const loginLink = `http://localhost:3000/change-password?token=${token}`;
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: 'abcxyz02016002@gmail.com',
                pass: 'nudi qjis hsmj pmqi',
            },
        });
        const mailOptions = {
            from: 'Admin <admin@gmail.com>',
            to: email,
            subject: 'Reset Password',
            html: `
                <p>Your password reset link:</p>
                <a href="${loginLink}">${loginLink}</a>
            `,
        };

        transporter.sendMail(mailOptions, (error, info) => {
            if (error) {
                console.error('Failed to send email', error);
                req.flash('error', 'Failed to send email');
                return res.redirect(req.get('referer'));
            }
            console.log('Email sent', info.response);
            req.flash('success', 'Token resent successfully');
            res.redirect(req.get('referer'));
        });
    } catch (error) {
        console.error('Failed to resend token', error);
        req.flash('error', 'Failed to resend token');
        res.redirect(req.get('referer'));
    }
});

app.post('/users/:userId', upload.single('profilePicture'), async(req, res) => {
    const userId = req.params.userId;
    const email = req.body;
    try {
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ message: 'Người dùng không tồn tại' });
        }
        if (req.file) {
            user.profilePicture = req.file.filename;
        }
        user.email = email;
        await user.save();
        res.json({ message: 'Thông tin người dùng đã được cập nhật' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Đã xảy ra lỗi' });
    }
});

app.get('/profile', async(req, res) => {
    const user = req.session.user;
    res.render('profile', { user });
});

app.get('/', (req, res) => {
    const token = req.session.token;
    try {
        const { username } = jwt.verify(token, 'your_secret_key');
        if (username === 'admin') {
            return res.redirect('/admin');
        } else {
            return res.redirect('/home');
        }
    } catch (error) {
        req.flash('error', 'Invalid token');
        return res.redirect('/login');
    }
});

app.get('/login', (req, res) => {
    res.render('login', { flashRegister: req.session.success, flash: req.flash() });
    delete req.session.success;
});

app.get('/profile-admin', (req, res) => {
    const user = req.session.user;
    res.render('profile-admin', { user });
});

app.get('/logout', (req, res) => {
    req.session.token = null;
    req.session.user = null;
    res.redirect('/login');
});

app.post('/login', async(req, res) => {
    try {
        const { username, password } = req.body;
        const user = await User.findOne({ username });
        if (!user) {
            req.flash('error', 'Invalid email or password');
            return res.redirect('/login');
        }
        if (user.isAccountLocked) {
            req.flash('error', 'Your account has been locked');
            return res.redirect('/login');
        }
        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) {
            req.flash('error', 'Invalid email or password');
            return res.redirect('/login');
        }
        if (user.isFirstLogin) {
            req.flash('error', 'Please login by clicking on the link in your email for the first time.');
            return res.redirect('/login');
        }
        const token = jwt.sign({ username }, 'your_secret_key', { expiresIn: '1h' });
        req.session.token = token;
        req.session.user = user;
        if (user.username === 'admin') {
            return res.redirect('/profile-admin');
        } else {
            return res.redirect('/profile');
        }
    } catch (error) {
        console.error('Login failed', error);
        req.flash('error', 'Login failed');
        res.redirect('/login');
    }
});

app.get('/admin', (req, res) => {
    Product.find({}).lean()
        .then(products => {
            const updatedProducts = products.map(product => {
                return {
                    ...product,
                    formattedCreatedAt: formatDate(product.createdAt)
                };
            });
            res.render('admin', { products: updatedProducts, flash: req.flash() });
        })
        .catch(err => {
            res.status(500).json({ error: 'Failed to fetch products' });
        });
});

function formatDate(date) {
    const formattedDate = new Date(date);
    const day = formattedDate.getDate().toString().padStart(2, '0');
    const month = (formattedDate.getMonth() + 1).toString().padStart(2, '0');
    const year = formattedDate.getFullYear();
    const hours = formattedDate.getHours().toString().padStart(2, '0');
    const minutes = formattedDate.getMinutes().toString().padStart(2, '0');
    const seconds = formattedDate.getSeconds().toString().padStart(2, '0');
    return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
}

app.get('/home', authenticateSaler, (req, res) => {
    Product.find({}).lean()
        .then(products => {
            const updatedProducts = products.map(product => {
                return {
                    ...product,
                    formattedCreatedAt: formatDate(product.createdAt)
                };
            });
            res.render('home', { products: updatedProducts, flash: req.flash() });
        })
        .catch(err => {
            res.status(500).json({ error: 'Failed to fetch products' });
        });
});

app.get('/payment', authenticateSaler, async(req, res) => {
    const user = req.session.user;
    const order = new Order({
        products: [],
        customer: null,
        saler: user._id,
        totalAmount: 0,
        amountPaid: 0,
        changeAmount: 0,
    });
    await order.save();
    const orderId = order._id;

    Product.find({}).lean()
        .then(products => {
            const updatedProducts = products.map(product => {
                return {
                    ...product,
                    formattedCreatedAt: formatDate(product.createdAt)
                };
            });
            res.render('payment', { user, products: updatedProducts, orderId: orderId, flash: req.flash() });
        })
        .catch(err => {
            res.status(500).json({ error: 'Failed to fetch products' });
        });
});

app.get('/invoice/:orderId', authenticateSaler, (req, res) => {
    const user = req.session.user;
    const orderId = req.params.orderId;
    Product.find({}).lean()
        .then(products => {
            const updatedProducts = products.map(product => {
                return {
                    ...product,
                    formattedCreatedAt: formatDate(product.createdAt)
                };
            });
            res.render('invoice', { user, products: updatedProducts, orderId: orderId, flash: req.flash() });
        })
        .catch(err => {
            res.status(500).json({ error: 'Failed to fetch products' });
        });
});

app.get('/change-password', (req, res) => {
    const { token } = req.query;
    res.render('change-password', { token, flash: req.flash() });
});

app.post('/change-password', async(req, res) => {
    try {
        const { token, newPassword, confirmPassword } = req.body;
        if (newPassword !== confirmPassword) {
            req.flash('error', 'Passwords do not match');
            return res.redirect('/change-password?token=' + token);
        }
        const { email } = jwt.verify(token, 'your_secret_key');
        const user = await User.findOne({ email });
        if (!user) {
            req.flash('error', 'Invalid token');
            return res.redirect('/change-password?token=' + token);
        }
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        user.password = hashedPassword;
        user.isFirstLogin = false;
        await user.save();
        req.session.success = 'Password reset successful';
        res.redirect('/login');
    } catch (error) {
        console.error('Password reset failed', error);
        if (error.name === 'TokenExpiredError') {
            req.flash('error', 'Token expired, please ask administrator\'s support to resend another email');
        } else {
            req.flash('error', 'Password reset failed: ' + error.message);
        }
        res.redirect('/change-password?token=' + req.body.token);
    }
});

app.get('/change-pw', (req, res) => {
    const user = req.session.user;
    if (user.username === 'admin') {
        res.render('change-pw-admin', { user, flash: req.flash() });
    } else {
        res.render('change-pw', { user, flash: req.flash() });
    }
});

app.post('/change-pw', async(req, res) => {
    const { currentPassword, newPassword, confirmNewPassword } = req.body;
    const userId = req.session.user.id;
    try {
        const user = await User.findById(userId);
        if (!user) {
            req.flash('error', 'Người dùng không tồn tại');
            if (req.session.user.username === 'admin') {
                return res.redirect('/change-pw-admin');
            }
            return res.redirect('/change-pw');
        }

        const isPasswordMatched = await bcrypt.compare(currentPassword, user.password);
        if (!isPasswordMatched) {
            req.flash('error', 'Mật khẩu hiện tại không chính xác');
            if (req.session.user.username === 'admin') {
                return res.redirect('/change-pw-admin');
            }
            return res.redirect('/change-pw');
        }
        if (newPassword !== confirmNewPassword) {
            req.flash('error', 'Mật khẩu mới và xác nhận mật khẩu mới không khớp');
            if (req.session.user.username === 'admin') {
                return res.redirect('/change-pw-admin');
            }
            return res.redirect('/change-pw');
        }
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        user.password = hashedPassword;
        await user.save();
        req.flash('success', 'Mật khẩu đã được thay đổi thành công');
        if (req.session.user.username === 'admin') {
            return res.redirect('/change-pw-admin');
        }
        return res.redirect('/change-pw');
    } catch (error) {
        console.error('Lỗi khi thay đổi mật khẩu:', error);
        req.flash('error', 'Đã xảy ra lỗi khi thay đổi mật khẩu');
        if (req.session.user.username === 'admin') {
            return res.redirect('/change-pw-admin');
        }
        return res.redirect('/change-pw');
    }
});

app.post('/products', (req, res) => {
    const product = req.body;
    Product.create(product)
        .then(createdProduct => {
            req.flash('success', 'Product created successfully');
            res.redirect('/product-management');
        })
        .catch(err => {
            req.flash('error', 'Failed to create product');
            res.redirect('/product-management');
        });
});

app.get('/product-management', (req, res) => {
    const user = req.session.user;
    Product.find({}).lean()
        .then(products => {
            const updatedProducts = products.map(product => {
                return {
                    ...product,
                    formattedCreatedAt: formatDate(product.createdAt)
                };
            });
            res.render('product-management', { user, products: updatedProducts, flash: req.flash() });
        })
        .catch(err => {
            req.flash('error', 'Failed to fetch products');
            res.redirect('/product-management');
        });
});

app.get('/add-product', async(req, res) => {
    const user = req.session.user;
    res.render('add-product', { user, flash: req.flash() });
});

app.get('/edit-product/:productId', async(req, res) => {
    const user = req.session.user;
    const productId = req.params.productId;
    try {
        const product = await Product.findById(productId).lean();
        if (product) {
            res.render('edit-product', { user, product });
        } else {
            req.flash('error', 'Product not found');
            res.redirect('/product-management');
        }
    } catch (err) {
        req.flash('error', 'Failed to retrieve product');
        res.redirect('/product-management');
    }
});

app.post('/products/edit/:productId', async(req, res) => {
    const productId = req.params.productId;
    const updatedProduct = req.body;
    try {
        const result = await Product.findByIdAndUpdate(productId, updatedProduct, { new: true });
        if (result) {
            req.flash('success', 'Product updated successfully');
            res.redirect('/product-management');
        } else {
            req.flash('error', 'Product not found');
            res.redirect('/product-management');
        }
    } catch (err) {
        req.flash('error', 'Failed to edit product');
        res.redirect('/product-management');
    }
});

app.get('/delete-product/:productId', async(req, res) => {
    const productId = req.params.productId;
    try {
        const productInOrders = await Order.countDocuments({ 'products.product': productId });
        if (productInOrders > 0) {
            req.flash('error', 'Product cannot be deleted as it is associated with orders');
            return res.redirect('/product-management');
        }
        const result = await Product.findByIdAndDelete(productId);
        if (result) {
            req.flash('success', 'Product deleted successfully');
            res.redirect('/product-management');
        } else {
            req.flash('error', 'Product not found');
            res.redirect('/product-management');
        }
    } catch (err) {
        console.error('Failed to delete product:', err);
        req.flash('error', 'Failed to delete product');
        res.redirect('/product-management');
    }
});

app.post('/customers', (req, res) => {
    const customer = req.body;
    Customer.create(customer)
        .then(createdCustomer => {
            res.status(201).json(createdCustomer);
        })
        .catch(err => {
            res.status(500).json({ error: 'Failed to create customer' });
        });
});

app.get('/purchase-history/:customerId', async(req, res) => {
    const user = req.session.user;
    try {
        const customerId = req.params.customerId;
        const purchaseHistory = await Order.find({ customer: customerId })
            .populate('customer', 'name')
            .populate('products.product', 'name')
            .sort({ purchaseDate: -1 });

        const purchaseHistoryInfo = purchaseHistory.map(order => ({
            purchaseDate: order.purchaseDate,
            totalAmount: order.totalAmount,
            amountPaid: order.amountPaid,
            changeAmount: order.changeAmount,
            productCount: order.products.length,
        }));
        res.render("purchase-history", { user, purchaseHistoryInfo })
    } catch (error) {
        console.error('Đã xảy ra lỗi:', error);
        res.status(500).json({ error: 'Đã xảy ra lỗi' });
    }
});

app.get('/customer-management', (req, res) => {
    const user = req.session.user;
    Customer.find({}).lean()
        .then(customers => {
            if (user.username === 'admin') res.render('customer-management-admin', { user, customers });
            else res.render('customer-management', { user, customers });
        })
        .catch(err => {
            res.status(500).json({ error: 'Failed to fetch customers' });
        });
});

app.get('/saler-management', (req, res) => {
    const user = req.session.user;
    User.find({ username: { $ne: 'admin' } }).lean()
        .then(salers => {
            res.render('saler-management', { user, salers, flash: req.flash() });
        })
        .catch(err => {
            req.flash('error', 'Failed to fetch salers');
            res.redirect('/saler-management');
        });
});

app.get('/saler-detail/:id', (req, res) => {
    const salerId = req.params.id;
    const user = req.session.user;
    Promise.all([
            Order.aggregate([{
                    $match: { saler: new mongoose.Types.ObjectId(salerId) }
                },
                {
                    $group: {
                        _id: null,
                        totalSales: { $sum: "$totalAmount" },
                        totalOrders: { $sum: 1 }
                    }
                }
            ]).exec(),
            User.findById(salerId).lean().exec()
        ])
        .then(([salesResult, saler]) => {
            const { totalSales, totalOrders } = salesResult[0] || { totalSales: 0, totalOrders: 0 };

            if (!saler) {
                req.flash('error', 'Saler not found');
                return res.redirect('/saler-detail');
            }
            res.render('saler-detail', { user, saler, totalSales, totalOrders, flash: req.flash() });
        })
        .catch(err => {
            req.flash('error', 'Failed to fetch saler or sales report');
            res.redirect('/saler-detail');
        });
});

app.post('/lock-account', (req, res) => {
    const userEmail = req.body.email;

    User.findOneAndUpdate({ email: userEmail }, { isAccountLocked: true })
        .then(user => {
            if (user) {
                req.flash('success', 'Account locked successfully');
            } else {
                req.flash('error', 'User not found');
            }
            res.redirect(req.get('referer'));
        })
        .catch(err => {
            req.flash('error', 'Failed to lock account');
            res.redirect(req.get('referer'));
        });
});

app.post('/unlock-account', (req, res) => {
    const userEmail = req.body.email;

    User.findOneAndUpdate({ email: userEmail }, { isAccountLocked: false })
        .then(user => {
            if (user) {
                req.flash('success', 'Account unlocked successfully');
            } else {
                req.flash('error', 'User not found');
            }
            res.redirect(req.get('referer'));
        })
        .catch(err => {
            req.flash('error', 'Failed to unlock account');
            res.redirect(req.get('referer'));
        });
});

app.get('/search-customer', async(req, res) => {
    const phoneNumber = req.query.phone;
    try {
        const customer = await Customer.findOne({ phone: phoneNumber });
        if (customer) {
            return res.json({ _id: customer._id, name: customer.name, address: customer.address });
        } else {
            return res.json({ message: 'Không tìm thấy khách hàng' });
        }
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: 'Lỗi truy vấn cơ sở dữ liệu' });
    }
});

app.get('/add-to-order/:orderId/:productId', async(req, res) => {
    try {
        const orderId = req.params.orderId;
        const productId = req.params.productId;
        const product = await Product.findById(productId);
        if (!product) {
            return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
        }
        const order = await Order.findById(orderId);
        if (!order) {
            return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
        }
        const existingProduct = order.products.find(item => item.product.equals(product._id));
        if (existingProduct) {
            existingProduct.quantity += 1;
        } else {
            order.products.push({ product: product._id, quantity: 1 });
        }
        order.totalAmount += product.retailPrice;
        await order.save();
        const updatedOrder = await Order.findById(orderId).lean().populate('products.product');
        return res.json(updatedOrder);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: 'Lỗi truy vấn cơ sở dữ liệu' });
    }
});

app.post('/update-quantity', async(req, res) => {
    const { orderId, productId, action } = req.body;
    try {
        const order = await Order.findOne({ _id: orderId, 'products.product': productId });
        if (order) {
            const product = order.products.find(p => p.product.toString() === productId);
            if (action === 'increase') {
                product.quantity += 1;
                order.totalAmount += product.product.retailPrice;
            } else if (action === 'decrease') {
                product.quantity -= 1;
                order.totalAmount -= product.product.retailPrice;
                if (product.quantity === 0) {
                    order.products = order.products.filter(p => p.product.toString() !== productId);
                    order.totalAmount = 0;
                }
            }
            await order.save();
            const updatedOrder = await Order.findById(orderId).lean().populate('products.product');
            return res.json(updatedOrder);
        } else {
            res.status(404).json({ message: 'Order or product not found' });
        }
    } catch (error) {
        console.error('Failed to update quantity', error);
        res.status(500).json({ message: 'Failed to update quantity' });
    }
});

app.post('/complete-order/:orderId', async(req, res) => {
    const orderId = req.params.orderId;
    const phone = req.body.phone;
    const amountPaid = req.body.amountPaid;
    const changeAmount = req.body.changeAmount;
    try {
        const customer = await Customer.findOne({ phone: phone });
        if (customer) {
            const customerId = customer._id;
            await Order.findByIdAndUpdate(orderId, {
                customer: customerId,
                amountPaid: amountPaid,
                changeAmount: changeAmount
            });
            res.redirect(`/generate-invoice/${orderId}`);
        } else {
            const newCustomer = new Customer({
                phone: phone,
                name: req.body.name,
                address: req.body.address
            });
            const savedCustomer = await newCustomer.save();
            const customerId = savedCustomer._id;
            await Order.findByIdAndUpdate(orderId, {
                customer: customerId,
                amountPaid: amountPaid,
                changeAmount: changeAmount
            });
            res.redirect(`/invoice/${orderId}`);
        }
    } catch (error) {
        console.error(error);
        res.status(500).send('Đã xảy ra lỗi');
    }
});

app.get('/generate-invoice/:orderId', async(req, res) => {
    const orderId = req.params.orderId;
    const doc = new PDFDocument();
    res.setHeader('Content-Disposition', `attachment; filename="invoice_${orderId}.pdf"`);
    res.setHeader('Content-Type', 'application/pdf');
    doc.pipe(res);

    try {
        const order = await Order.findById(orderId)
            .populate('customer', 'name address')
            .populate('products.product', 'name retailPrice');
        if (!order) {
            doc.text('Error: Order not found');
            doc.end();
            return;
        }
        doc.fontSize(20).text('Invoice', { align: 'center' });
        doc.text('---------------------------');
        doc.fontSize(14).text(`Customer: ${order.customer.name}`);
        doc.fontSize(12).text(`Address: ${order.customer.address}`);
        doc.text('---------------------------');

        const tableTop = 200;
        const tableLeft = 50;
        const tableRight = 400;
        const tableRowHeight = 20;
        const tableCol1Width = 200;
        const tableCol2Width = 80;
        const tableCol3Width = 80;
        const tableCol4Width = 100;
        doc
            .fontSize(12)
            .text('Product', tableLeft, tableTop, { width: tableCol1Width, align: 'left' })
            .text('Quantity', tableLeft + tableCol1Width, tableTop, { width: tableCol2Width, align: 'right' })
            .text('Price', tableLeft + tableCol1Width + tableCol2Width, tableTop, { width: tableCol3Width, align: 'right' })
            .text('Total', tableLeft + tableCol1Width + tableCol2Width + tableCol3Width, tableTop, { width: tableCol4Width, align: 'right' });
        let tableY = tableTop + tableRowHeight;
        order.products.forEach((item) => {
            const product = item.product;
            const quantity = item.quantity;
            const totalPrice = quantity * product.retailPrice;
            doc
                .fontSize(12)
                .text(product.name, tableLeft, tableY, { width: tableCol1Width, align: 'left' })
                .text(quantity.toString(), tableLeft + tableCol1Width, tableY, { width: tableCol2Width, align: 'right' })
                .text(product.retailPrice.toString(), tableLeft + tableCol1Width + tableCol2Width, tableY, { width: tableCol3Width, align: 'right' })
                .text(totalPrice.toString(), tableLeft + tableCol1Width + tableCol2Width + tableCol3Width, tableY, { width: tableCol4Width, align: 'right' });
            tableY += tableRowHeight;
        });
        doc.text('---------------------------');
        doc.fontSize(14).text(`Total Amount: ${order.totalAmount}`, { align: 'right' });
        doc.fontSize(14).text(`Amount Paid: ${order.amountPaid}`, { align: 'right' });
        doc.fontSize(14).text(`Change Amount: ${order.changeAmount}`, { align: 'right' });

        doc.end();
        req.flash('success', 'Invoice generated successfully');
    } catch (error) {
        console.error(error);
        doc.text('Error: An error occurred');
        doc.end();
    }
});

app.get('/reports-saler', async(req, res) => {
    const user = req.session.user;
    const { start, end } = req.query;
    const startDate = start ? moment(start).startOf('day').toDate() : moment().startOf('day').toDate();
    const endDate = end ? moment(end).endOf('day').toDate() : moment().endOf('day').toDate();
    try {
        const orders = await Order.find({
            purchaseDate: { $gte: startDate, $lte: endDate }
        }).lean().populate('customer', 'name').populate('products.product', 'name').sort({ purchaseDate: 'desc' });
        const totalAmountReceived = orders.reduce((total, order) => total + order.amountPaid, 0);
        let totalOrders = 0;
        let totalProducts = 0;
        orders.forEach(order => {
            totalOrders++;
            totalProducts += order.products.reduce((total, product) => total + product.quantity, 0);
        });
        res.render('reports-saler', {
            user,
            startDate: formatDate(startDate),
            endDate: formatDate(endDate),
            totalAmountReceived,
            totalOrders,
            totalProducts,
            orders: orders.map(order => ({
                ...order,
                purchaseDate: formatDate(order.purchaseDate)
            }))
        });
    } catch (error) {
        console.error(error);
        res.render('error', {
            message: 'An error occurred while generating the report.'
        });
    }
});

app.get('/reports-admin', async(req, res) => {
    const user = req.session.user;
    const { start, end } = req.query;
    const startDate = start ? moment(start).startOf('day').toDate() : moment().startOf('day').toDate();
    const endDate = end ? moment(end).endOf('day').toDate() : moment().endOf('day').toDate();
    try {
        const orders = await Order.find({
            purchaseDate: { $gte: startDate, $lte: endDate }
        }).lean().populate('customer', 'name').populate('products.product', 'name').sort({ purchaseDate: 'desc' });
        const totalAmountReceived = orders.reduce((total, order) => total + order.amountPaid, 0);
        let totalOrders = 0;
        let totalProducts = 0;
        orders.forEach(order => {
            totalOrders++;
            totalProducts += order.products.reduce((total, product) => total + product.quantity, 0);
        });
        const productIds = orders.flatMap(order => order.products.map(product => product.product));
        const products = await Product.find({ _id: { $in: productIds } }).lean();
        const totalProfit = sumBy(orders, order => {
            return sumBy(order.products, product => {
                const foundProduct = products.find(p => p._id.toString() === product._id.toString());
                if (foundProduct) {
                    const profit = (foundProduct.retailPrice - foundProduct.importPrice) * product.quantity;
                    return profit;
                }
                return 0;
            });
        });

        res.render('reports-admin', {
            user,
            startDate: formatDate(startDate),
            endDate: formatDate(endDate),
            totalAmountReceived,
            totalOrders,
            totalProducts,
            totalProfit,
            orders: orders.map(order => ({
                ...order,
                purchaseDate: formatDate(order.purchaseDate),
                totalProducts: order.products.reduce((sum, product) => sum + product.quantity, 0)
            }))
        });
    } catch (error) {
        console.error(error);
        res.render('error', {
            message: 'An error occurred while generating the report.'
        });
    }
});

app.listen(3000, () => {
    console.log('Server started on port 3000');
});