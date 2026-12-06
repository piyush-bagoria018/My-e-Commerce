import express from "express";
import {
  createProduct,
  getProducts,
  getProductById,
  updateProduct,
  deleteProduct,
} from "../controllers/product.controller.js";
import { upload } from "../middlewares/multerFileUpload.middleware.js";
import { verifyJWT, verifyAdmin } from "../middlewares/auth.middleware.js";

const router = express.Router();

router
  .route("/create")
  .post(verifyJWT, verifyAdmin, upload.array("productImages", 5), createProduct);

router.route("/all").get(getProducts);
router.route("/:id").get(getProductById);

router
  .route("/:id/update")
  .put(verifyJWT, verifyAdmin, upload.array("productImages", 5), updateProduct);

router.route("/:id/delete").delete(verifyJWT, verifyAdmin, deleteProduct);

export default router;
