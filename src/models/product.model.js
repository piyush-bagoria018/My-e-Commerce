import mongoose from 'mongoose';
import slugify from 'slugify';

const productSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        required: true,
        trim: true
    },
    price: {
        type: Number,
        required: true,
        min: 0
    },
    priceHistory: [
        {
            date: { type: Date, default: Date.now },
            price: { type: Number, required: true },
        },
    ],
    category: {
        type: String,
        required: true,
        trim: true
    },
    stock: {
        type: Number,
        required: true,
        min: 0
    },
    productImages: [{
        type: String,
    }],
    hasVariants: {
        type: Boolean,
        default: false,
    },
    isFeatured: {
        type: Boolean,
        default: false
    },
    ratings: {
        type: Number,
        default: 0,
        min: 0,
        max: 5
    },
    aiCache: {
        explanation: { type: String, default: '' },
        confidence: { type: String, default: '' },
        cachedAt: { type: Date, default: null },
        analysis: {
            verdict: { type: String, default: '' },
            dropProbability: { type: Number, default: 0 },
            mlReason: { type: String, default: '' },
            fairRange: {
                low: { type: Number, default: 0 },
                high: { type: Number, default: 0 },
            },
            currentPrice: { type: Number, default: 0 },
        },
    },
    slug: {
        type: String,
        unique: true
    }
}, {
    timestamps: true
});

// Generate slug from name before saving.
// Use promise-style middleware to avoid callback signature issues.
productSchema.pre('save', function() {
    if (this.isModified('name')) {
        this.slug = slugify(this.name, { lower: true, strict: true });
    }
});

const Product = mongoose.model('Product', productSchema);

export default Product;