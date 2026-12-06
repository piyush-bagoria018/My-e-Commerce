import { v2 as cloudinary } from "cloudinary";
import fs from "fs";

let isConfigured = false;

function ensureCloudinaryConfigured() {
  if (isConfigured) return;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
  isConfigured = true;
}

export function extractCloudinaryPublicId(imageUrlOrId) {
  if (!imageUrlOrId || typeof imageUrlOrId !== "string") return null;
  if (!imageUrlOrId.includes("res.cloudinary.com")) {
    return imageUrlOrId;
  }

  try {
    const parsedUrl = new URL(imageUrlOrId);
    const uploadMarker = "/upload/";
    const markerIndex = parsedUrl.pathname.indexOf(uploadMarker);
    if (markerIndex === -1) return null;

    const afterUpload = parsedUrl.pathname
      .slice(markerIndex + uploadMarker.length)
      .replace(/^v\d+\//, "");

    const lastDotIndex = afterUpload.lastIndexOf(".");
    return lastDotIndex > 0 ? afterUpload.slice(0, lastDotIndex) : afterUpload;
  } catch {
    return null;
  }
}

const uploadOnCloudinary = async (localFilePath) => {
  ensureCloudinaryConfigured();
  try {
    if (!localFilePath) return null;
    const response = await cloudinary.uploader.upload(localFilePath, {
      resource_type: "auto",
    });
    if (fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath);
    }
    return response;
  } catch (error) {
    if (localFilePath && fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath);
    }
    throw error;
  }
};

const deleteFromCloudinary = async (publicIdOrUrl) => {
  ensureCloudinaryConfigured();
  const publicId = extractCloudinaryPublicId(publicIdOrUrl);
  if (!publicId) return null;

  try {
    return await cloudinary.uploader.destroy(publicId);
  } catch {
    return null;
  }
};

export { uploadOnCloudinary, deleteFromCloudinary };
