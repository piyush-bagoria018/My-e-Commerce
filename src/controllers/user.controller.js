import { asyncHandler } from "../utils/AsyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { User } from "../models/user.model.js";
import jwt from "jsonwebtoken";

const ACCESS_COOKIE_MAX_AGE_MS = 15 * 60 * 1000;
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const DEMO_USER_EMAIL =
  (process.env.DEMO_USER_EMAIL || "demo@storenova.in").trim().toLowerCase();
const DEMO_USER_PASSWORD = process.env.DEMO_USER_PASSWORD || "Demo@1234";
const DEMO_USER_NAME = "Demo Shopper";

export const getBaseCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
  };
};

const getAccessCookieOptions = () => ({
  ...getBaseCookieOptions(),
  maxAge: ACCESS_COOKIE_MAX_AGE_MS,
});

const getRefreshCookieOptions = () => ({
  ...getBaseCookieOptions(),
  maxAge: REFRESH_COOKIE_MAX_AGE_MS,
});

const generateAccessAndRefreshTokens = async (userId) => {
  try {
    const user = await User.findById(userId);
    if (!user) {
      throw new ApiError(404, "User not found");
    }

    const accessToken = user.generateAccessToken();
    const refreshToken = user.generateRefreshToken();

    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });

    return { accessToken, refreshToken };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    throw new ApiError(
      500,
      "Something went wrong while generating refresh and access token"
    );
  }
};

const registerUser = asyncHandler(async (req, res) => {
  const { fullname, email, phone, password } = req.body || {};

  const normalizedFullname =
    typeof fullname === "string" ? fullname.trim() : "";
  const normalizedPassword = typeof password === "string" ? password : "";

  if (!normalizedFullname || !normalizedPassword.trim()) {
    throw new ApiError(400, "Full Name and Password are required");
  }

  if (normalizedPassword.trim().length < 6) {
    throw new ApiError(400, "Password must be at least 6 characters long");
  }

  const normalizedEmail =
    typeof email === "string" && email.trim()
      ? email.trim().toLowerCase()
      : null;
  const normalizedPhone =
    typeof phone === "string" && phone.trim() ? phone.trim() : null;

  if (!normalizedEmail && !normalizedPhone) {
    throw new ApiError(400, "Either Email or Phone Number is required");
  }

  if (normalizedEmail) {
    const userWithEmail = await User.findOne({ email: normalizedEmail });
    if (userWithEmail) {
      throw new ApiError(409, "User with email already exists");
    }
  }

  if (normalizedPhone) {
    const userWithPhone = await User.findOne({ phone: normalizedPhone });
    if (userWithPhone) {
      throw new ApiError(409, "User with phone already exists");
    }
  }

  const user = await User.create({
    fullname: normalizedFullname,
    ...(normalizedEmail && { email: normalizedEmail }),
    ...(normalizedPhone && { phone: normalizedPhone }),
    password: normalizedPassword,
  });

  const createdUser = await User.findById(user._id).select(
    "-password -refreshToken"
  );

  if (!createdUser) {
    throw new ApiError(500, "Something went wrong while registering the user");
  }

  return res
    .status(201)
    .json(new ApiResponse(201, createdUser, "User registered successfully"));
});

const loginUser = asyncHandler(async (req, res) => {
  const { email, phone, password } = req.body || {};

  const normalizedEmail =
    typeof email === "string" && email.trim()
      ? email.trim().toLowerCase()
      : null;
  const normalizedPhone =
    typeof phone === "string" && phone.trim() ? phone.trim() : null;

  if (!normalizedEmail && !normalizedPhone) {
    throw new ApiError(400, "Email or phone is required");
  }

  if (typeof password !== "string" || !password.trim()) {
    throw new ApiError(400, "Password is required");
  }

  const user = normalizedEmail
    ? await User.findOne({ email: normalizedEmail })
    : await User.findOne({ phone: normalizedPhone });

  if (!user) {
    throw new ApiError(404, "User does not exist");
  }

  const isPasswordValid = await user.isPasswordCorrect(password);

  if (!isPasswordValid) {
    throw new ApiError(401, "Invalid user credentials");
  }

  const { accessToken, refreshToken } = await generateAccessAndRefreshTokens(
    user._id
  );

  const loggedInUser = await User.findById(user._id).select(
    "-password -refreshToken"
  );

  return res
    .status(200)
    .cookie("accessToken", accessToken, getAccessCookieOptions())
    .cookie("refreshToken", refreshToken, getRefreshCookieOptions())
    .json(
      new ApiResponse(
        200,
        { user: loggedInUser },
        "User logged in successfully"
      )
    );
});

const demoLogin = asyncHandler(async (_req, res) => {
  let demoUser = await User.findOne({ email: DEMO_USER_EMAIL });

  if (!demoUser) {
    demoUser = await User.create({
      fullname: DEMO_USER_NAME,
      email: DEMO_USER_EMAIL,
      password: DEMO_USER_PASSWORD,
      role: "user",
      address: [
        {
          street: "42 Connaught Place",
          city: "New Delhi",
          state: "Delhi",
          country: "India",
          zipCode: "110001",
          isDefault: true,
        },
      ],
    });
  } else if (demoUser.role !== "user") {
    throw new ApiError(403, "Demo login is restricted to non-admin accounts");
  }

  const { accessToken, refreshToken } = await generateAccessAndRefreshTokens(
    demoUser._id
  );

  const loggedInUser = await User.findById(demoUser._id).select(
    "-password -refreshToken"
  );

  return res
    .status(200)
    .cookie("accessToken", accessToken, getAccessCookieOptions())
    .cookie("refreshToken", refreshToken, getRefreshCookieOptions())
    .json(
      new ApiResponse(
        200,
        { user: loggedInUser },
        "Signed in with demo shopper account"
      )
    );
});

const logoutUser = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(
    req.user._id,
    {
      $unset: {
        refreshToken: 1,
      },
    },
    {
      new: true,
    }
  );

  const clearOptions = getBaseCookieOptions();

  return res
    .status(200)
    .clearCookie("accessToken", clearOptions)
    .clearCookie("refreshToken", clearOptions)
    .json(new ApiResponse(200, {}, "User logged out successfully"));
});

const refreshAccessToken = asyncHandler(async (req, res) => {
  const incomingRefreshToken =
    req.cookies?.refreshToken || req.body?.refreshToken;

  if (!incomingRefreshToken) {
    throw new ApiError(401, "Unauthorized request");
  }

  try {
    const decodedToken = jwt.verify(
      incomingRefreshToken,
      process.env.REFRESH_TOKEN_SECRET
    );

    const user = await User.findById(decodedToken?._id);

    if (!user) {
      throw new ApiError(401, "Invalid refresh token");
    }

    if (incomingRefreshToken !== user.refreshToken) {
      // Token reuse detected: revoke stored refresh token for safety
      await User.findByIdAndUpdate(user._id, {
        $unset: { refreshToken: 1 },
      });
      throw new ApiError(401, "Refresh token is expired or already used");
    }

    const { accessToken, refreshToken: newRefreshToken } =
      await generateAccessAndRefreshTokens(user._id);

    return res
      .status(200)
      .cookie("accessToken", accessToken, getAccessCookieOptions())
      .cookie("refreshToken", newRefreshToken, getRefreshCookieOptions())
      .json(
        new ApiResponse(200, { refreshed: true }, "Access token refreshed")
      );
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    throw new ApiError(401, error?.message || "Invalid refresh token");
  }
});

const changeCurrentUserPassword = asyncHandler(async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};

  if (
    typeof oldPassword !== "string" ||
    !oldPassword.trim() ||
    typeof newPassword !== "string" ||
    newPassword.trim().length < 6
  ) {
    throw new ApiError(
      400,
      "Old password and a new password (min 6 characters) are required"
    );
  }

  const user = await User.findById(req.user?._id);
  if (!user) {
    throw new ApiError(404, "User not found");
  }

  const isPasswordCorrect = await user.isPasswordCorrect(oldPassword);
  if (!isPasswordCorrect) {
    throw new ApiError(400, "Old password is incorrect");
  }

  user.password = newPassword;
  await user.save({ validateBeforeSave: false });

  return res
    .status(200)
    .json(new ApiResponse(200, {}, "Password changed successfully"));
});

const getCurrentUser = asyncHandler(async (req, res) => {
  return res
    .status(200)
    .json(new ApiResponse(200, req.user, "Current user fetched successfully"));
});

const updateAccountDetails = asyncHandler(async (req, res) => {
  const { fullname, email, phone, address } = req.body || {};
  const userId = req.user._id;

  const updates = {};

  if (typeof fullname === "string" && fullname.trim()) {
    updates.fullname = fullname.trim();
  }
  if (typeof email === "string" && email.trim()) {
    updates.email = email.trim().toLowerCase();
  }
  if (typeof phone === "string" && phone.trim()) {
    updates.phone = phone.trim();
  }
  if (Array.isArray(address)) {
    updates.address = address;
  }

  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, "At least one field is required to update");
  }

  const updatedUser = await User.findByIdAndUpdate(
    userId,
    { $set: updates },
    { new: true, runValidators: true }
  ).select("-password -refreshToken");

  if (!updatedUser) {
    throw new ApiError(404, "User not found");
  }

  return res
    .status(200)
    .json(
      new ApiResponse(200, updatedUser, "Account details updated successfully")
    );
});

export {
  registerUser,
  loginUser,
  demoLogin,
  logoutUser,
  refreshAccessToken,
  changeCurrentUserPassword,
  getCurrentUser,
  updateAccountDetails,
};
